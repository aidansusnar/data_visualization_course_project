const decadeSelect = document.querySelector("#decade");
const genreSelect = document.querySelector("#genre");
const januaryToggle = document.querySelector("#include-jan-1");
const chartStatus = document.querySelector("#chart-status");

function monthlyCounts(movies, decade, genre, includeJanuaryFirst) {
  const counts = Array(12).fill(0);

  for (const movie of movies) {
    if (decade !== "all" && movie.decade !== decade) continue;
    if (genre !== "all" && !movie.genres.includes(genre)) continue;
    if (!includeJanuaryFirst && movie.januaryFirst) continue;
    counts[movie.month] += 1;
  }

  return counts;
}

function drawClock(movies) {
  const svg = d3.select("#horror-clock");
  const center = svg.select(".clock-center");
  const formatCount = d3.format(",d");
  const formatShare = d3.format(".1%");
  const formatRing = d3.format(".0%");
  const fullMonth = d3.utcFormat("%B");
  const shortMonth = d3.utcFormat("%b");
  const months = d3.range(12).map(index => {
    const date = new Date(Date.UTC(2000, index, 1));
    return { index, name: fullMonth(date), shortName: shortMonth(date) };
  });

  const lastYear = d3.max(movies, movie => movie.year);
  const lastDecade = Math.floor(lastYear / 10) * 10;
  const decades = d3.sort(new Set(movies.map(movie => movie.decade)), Number);

  d3.select(decadeSelect).selectAll("option.decade")
    .data(decades)
    .join("option")
    .attr("class", "decade")
    .attr("value", decade => decade)
    .text(decade => Number(decade) === lastDecade && lastYear < lastDecade + 9
      ? `${decade}–${lastYear}`
      : `${decade}s`);

  // Round the peak across all filter combinations up to the next 10% ring.
  const genres = Array.from(genreSelect.options, option => option.value);
  const selections = d3.cross(["all", ...decades], genres, [false, true]);
  const peakShare = d3.max(selections, ([decade, genre, includeJanuaryFirst]) => {
    const counts = monthlyCounts(movies, decade, genre, includeJanuaryFirst);
    const total = d3.sum(counts);
    return total ? d3.max(counts) / total : 0;
  });
  const ringCount = Math.max(1, Math.ceil(peakShare * 10));
  const ringValues = d3.range(1, ringCount + 1).map(step => step / 10);

  const innerRadius = 90;
  const outerRadius = 225;
  const labelRadius = 250;
  const maxShare = ringCount / 10;
  const radius = d3.scaleLinear().domain([0, maxShare]).range([innerRadius, outerRadius]);
  const monthAngle = (2 * Math.PI) / months.length;
  const angle = month => month.index * monthAngle;
  const monthArc = d3.arc()
    .innerRadius(innerRadius)
    .outerRadius(month => radius(month.share))
    .startAngle(month => angle(month) - monthAngle * 0.34)
    .endAngle(month => angle(month) + monthAngle * 0.34)
    .cornerRadius(4);
  const trackArc = month => monthArc({ ...month, share: maxShare });

  svg.select(".tracks").selectAll("path")
    .data(months)
    .join("path")
    .attr("d", trackArc);

  svg.select(".rings").selectAll("circle")
    .data(ringValues)
    .join("circle")
    .attr("r", radius);

  const gapAngle = monthAngle / 2;
  svg.select(".ring-labels").selectAll("text")
    .data(ringValues)
    .join("text")
    .attr("x", share => radius(share) * Math.sin(gapAngle))
    .attr("y", share => -radius(share) * Math.cos(gapAngle))
    .attr("dominant-baseline", "middle")
    .text(formatRing);

  let hoveredIndex = null;
  let focusedIndex = null;
  let monthlyData = [];
  let peakMonth = null;
  let total = 0;

  const sectors = svg.select(".months").selectAll(".month")
    .data(months)
    .join("g")
    .attr("class", "month")
    .attr("tabindex", 0)
    .attr("role", "img")
    .on("pointerenter", (event, month) => {
      if (event.pointerType === "touch") return;
      hoveredIndex = month.index;
      showDetail();
    })
    .on("pointerleave", () => {
      hoveredIndex = null;
      showDetail();
    })
    .on("pointerup", function (event) {
      if (event.pointerType === "touch") this.focus();
    })
    .on("focus", (event, month) => {
      focusedIndex = month.index;
      showDetail();
    })
    .on("blur", () => {
      focusedIndex = null;
      showDetail();
    });

  sectors.append("path").attr("class", "month-bar");
  sectors.append("path").attr("class", "month-target").attr("d", trackArc);
  sectors.append("text")
    .attr("class", "month-label")
    .attr("x", month => labelRadius * Math.sin(angle(month)))
    .attr("y", month => -labelRadius * Math.cos(angle(month)))
    .attr("dominant-baseline", "middle")
    .text(month => month.shortName.toUpperCase());

  function showDetail() {
    const month = monthlyData[hoveredIndex ?? focusedIndex] ?? peakMonth;
    sectors.classed("is-active", item => item === month);
    center.classed("is-active", Boolean(month));
    center.select(".center-label").text(month ? month.name : "All months");
    center.select(".center-value").text(month ? formatShare(month.share) : formatCount(total));
    center.select(".center-detail").text(month
      ? `${formatCount(month.count)} ${month.count === 1 ? "release" : "releases"}`
      : "releases in selection");
  }

  function render(animate) {
    const counts = monthlyCounts(movies, decadeSelect.value, genreSelect.value, januaryToggle.checked);
    total = d3.sum(counts);
    monthlyData = months.map((month, index) => ({
      ...month,
      count: counts[index],
      share: total ? counts[index] / total : 0
    }));
    const peakCount = d3.max(counts);
    // Months are ordered from January, so a tie uses the earliest month.
    peakMonth = peakCount ? monthlyData.find(month => month.count === peakCount) : null;

    const bars = sectors.data(monthlyData)
      .attr("aria-label", month => `${month.name}, ${formatCount(month.count)} releases, ${formatShare(month.share)}`)
      .select(".month-bar")
      .interrupt();

    if (animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      bars.transition().duration(450).ease(d3.easeCubicInOut)
        .attrTween("d", function (month) {
          // Start from the visible length even if another filter change interrupts the animation.
          const tween = d3.interpolateNumber(this.currentShare, month.share);
          return progress => {
            this.currentShare = tween(progress);
            return monthArc({ ...month, share: this.currentShare });
          };
        });
    } else {
      bars.attr("d", function (month) {
        this.currentShare = month.share;
        return monthArc(month);
      });
    }

    showDetail();
    chartStatus.textContent = peakMonth
      ? `${formatCount(total)} releases in this selection. ${peakMonth.name} has the highest share with ${formatCount(peakMonth.count)} releases (${formatShare(peakMonth.share)}).`
      : "No releases in this selection.";
  }

  render(false);
  document.querySelector("#filters").disabled = false;
  [decadeSelect, genreSelect, januaryToggle].forEach(control => {
    control.addEventListener("change", () => render(true));
  });
}

function showError(message) {
  document.querySelector(".center-label").textContent = "Data unavailable";
  document.querySelector("#clock-help").hidden = true;
  chartStatus.textContent = "";
  const error = document.querySelector("#chart-error");
  error.textContent = message;
  error.hidden = false;
}

async function loadClock() {
  if (typeof d3 === "undefined") {
    showError("D3 could not load. Check your internet connection and reload the page.");
    return;
  }

  const parseDate = d3.utcParse("%Y-%m-%d");
  const formatDate = d3.utcFormat("%Y-%m-%d");

  try {
    const movies = await d3.csv("./data/horror_movies.csv", row => {
      if (row.status !== "Released") return null;

      const date = parseDate(row.release_date);
      // Parsing can roll dates like February 30 into the following month.
      if (!date || formatDate(date) !== row.release_date) return null;

      const year = date.getUTCFullYear();
      const month = date.getUTCMonth();
      return {
        year,
        decade: String(Math.floor(year / 10) * 10),
        month,
        januaryFirst: month === 0 && date.getUTCDate() === 1,
        genres: row.genre_names.split(",").map(genre => genre.trim())
      };
    });

    if (!movies.length) {
      showError("The CSV contains no released movies with valid dates.");
      return;
    }

    drawClock(movies);
  } catch (error) {
    console.error(error);
    showError("The release data could not load. Open this page through a local web server or GitHub Pages.");
  }
}

loadClock();
