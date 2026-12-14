/**
 * VizHub Chart Tools  —  window.VizTools
 * ========================================
 * All toolbar button handlers live here.
 * Depends on:
 *   d3        (loaded in <head>)
 *   jsPDF     (loaded in base.html)
 *   html2canvas (loaded in base.html)
 *
 * Reads from the chart module (bar_chart.html):
 *   window._chartData              { bar:[{label,value}], line:[{year,value}] }
 *   window._currentIndicatorName   string
 *   window.chartZoom               { in(), out(), reset() }
 */

(function (global) {
  "use strict";

  // ── Internal helpers ──────────────────────────────────────────────────

  /** Show a brief toast message. */
  function toast(msg, duration) {
    duration = duration || 2200;
    var el   = document.getElementById("viz-toast");
    var txt  = document.getElementById("viz-toast-text");
    if (!el || !txt) return;
    txt.textContent = msg;
    el.classList.remove("hidden");
    el.style.opacity = "1";
    clearTimeout(el._toastTimer);
    el._toastTimer = setTimeout(function () {
      el.style.opacity = "0";
      setTimeout(function () { el.classList.add("hidden"); el.style.opacity = ""; }, 300);
    }, duration);
  }

  /** Trigger a file download from a Blob or data-URL. */
  function triggerDownload(url, filename) {
    var a    = document.createElement("a");
    a.href   = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 200);
  }

  /** Return the active SVG selection (bar chart preferred; falls back to line). */
  function getActiveSVG() {
    return document.getElementById("bar-svg") || document.getElementById("line-svg");
  }

  /** Serialise an SVG element to a Blob. Inlines a white background rect first. */
  function svgToBlob(svgEl) {
    // Clone so we don't mutate the live DOM
    var clone = svgEl.cloneNode(true);
    // Force white background for PNG rendering
    var bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    bg.setAttribute("width",  svgEl.getAttribute("width")  || svgEl.clientWidth);
    bg.setAttribute("height", svgEl.getAttribute("height") || svgEl.clientHeight);
    bg.setAttribute("fill",   "#ffffff");
    clone.insertBefore(bg, clone.firstChild);

    // Embed the Inter font so exported SVG looks right offline
    var style = document.createElementNS("http://www.w3.org/2000/svg", "style");
    style.textContent =
      "@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');";
    clone.insertBefore(style, clone.firstChild);

    var serialised = new XMLSerializer().serializeToString(clone);
    return new Blob([serialised], { type: "image/svg+xml;charset=utf-8" });
  }

  /** Render an SVG element to a canvas at 2× pixel density, return a Promise<canvas>. */
  function svgToCanvas(svgEl) {
    return new Promise(function (resolve, reject) {
      var W    = +(svgEl.getAttribute("width")  || svgEl.clientWidth  || 800);
      var H    = +(svgEl.getAttribute("height") || svgEl.clientHeight || 500);
      var blob = svgToBlob(svgEl);
      var url  = URL.createObjectURL(blob);
      var img  = new Image();
      img.onload = function () {
        var canvas   = document.createElement("canvas");
        canvas.width  = W * 2;
        canvas.height = H * 2;
        var ctx = canvas.getContext("2d");
        ctx.scale(2, 2);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, W, H);
        ctx.drawImage(img, 0, 0, W, H);
        URL.revokeObjectURL(url);
        resolve(canvas);
      };
      img.onerror = reject;
      img.src = url;
    });
  }

  /** Safe filename: strip non-ASCII, replace spaces. */
  function safeName(str) {
    return (str || "chart")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/\s+/g, "_")
      .toLowerCase() || "chart";
  }

  // ── PDF helpers ───────────────────────────────────────────────────────

  function setPdfProgress(pct) {
    var bar = document.getElementById("pdf-progress");
    if (bar) bar.style.width = pct + "%";
  }

  function showPdfModal() {
    var m = document.getElementById("pdf-modal");
    if (m) { m.classList.remove("hidden"); setPdfProgress(0); }
  }

  function hidePdfModal() {
    var m = document.getElementById("pdf-modal");
    if (m) m.classList.add("hidden");
  }

  // ── Public VizTools namespace ─────────────────────────────────────────

  var VizTools = {};

  // ── PNG export ───────────────────────────────────────────────────────
  VizTools.downloadPNG = function () {
    // Capture both charts stacked in one canvas
    var barSvg  = document.getElementById("bar-svg");
    var lineSvg = document.getElementById("line-svg");
    var targets = [barSvg, lineSvg].filter(Boolean);

    if (!targets.length) { toast("No chart to export."); return; }

    var name = safeName(window._currentIndicatorName || "chart");

    // If only one chart is visible just download that
    if (targets.length === 1) {
      svgToCanvas(targets[0]).then(function (canvas) {
        triggerDownload(canvas.toDataURL("image/png"), name + "-chart.png");
        toast("PNG downloaded ✓");
      }).catch(function () { toast("PNG export failed."); });
      return;
    }

    // Combine both SVGs vertically
    Promise.all(targets.map(svgToCanvas)).then(function (canvases) {
      var totalH = canvases.reduce(function (s, c) { return s + c.height; }, 0);
      var maxW   = Math.max.apply(null, canvases.map(function (c) { return c.width; }));
      var out    = document.createElement("canvas");
      out.width  = maxW;
      out.height = totalH + 24;   // 12px gap between charts
      var ctx    = out.getContext("2d");
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(0, 0, out.width, out.height);
      var y = 0;
      canvases.forEach(function (c) {
        ctx.drawImage(c, 0, y);
        y += c.height + 12;
      });
      triggerDownload(out.toDataURL("image/png"), name + "-charts.png");
      toast("PNG downloaded ✓");
    }).catch(function () { toast("PNG export failed."); });
  };

  // ── SVG export ───────────────────────────────────────────────────────
  VizTools.downloadSVG = function () {
    var svgEl = getActiveSVG();
    if (!svgEl) { toast("No chart to export."); return; }
    var name  = safeName(window._currentIndicatorName || "chart");
    var blob  = svgToBlob(svgEl);
    triggerDownload(URL.createObjectURL(blob), name + "-chart.svg");
    toast("SVG downloaded ✓");
  };

  // ── CSV export ───────────────────────────────────────────────────────
  VizTools.downloadCSV = function () {
    var data = window._chartData;
    if (!data) { toast("No data available."); return; }
    var name = safeName(window._currentIndicatorName || "data");

    var rows = ["Location,Value"];
    (data.bar || []).forEach(function (d) {
      rows.push('"' + (d.label || "").replace(/"/g, '""') + '",' + d.value);
    });
    rows.push("");
    rows.push("Year,Value");
    (data.line || []).forEach(function (d) {
      rows.push(d.year + "," + d.value);
    });

    var blob = new Blob([rows.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    triggerDownload(URL.createObjectURL(blob), name + "-data.csv");
    toast("CSV downloaded ✓");
  };

  // ── JSON export ──────────────────────────────────────────────────────
  VizTools.downloadJSON = function () {
    var data = window._chartData;
    if (!data) { toast("No data available."); return; }
    var name     = safeName(window._currentIndicatorName || "data");
    var payload  = {
      indicator: window._currentIndicatorName || "",
      exported:  new Date().toISOString(),
      bar_chart_by_location: data.bar  || [],
      line_chart_by_year:    data.line || [],
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    triggerDownload(URL.createObjectURL(blob), name + "-data.json");
    toast("JSON downloaded ✓");
  };

  // ── PDF export ───────────────────────────────────────────────────────
  VizTools.downloadPDF = function () {
    if (typeof window.jspdf === "undefined" || typeof html2canvas === "undefined") {
      toast("PDF libraries not loaded yet — try again in a moment.");
      return;
    }

    var name = safeName(window._currentIndicatorName || "report");
    showPdfModal();

    // --- Step 1: render charts to canvases (40%)
    var barSvg  = document.getElementById("bar-svg");
    var lineSvg = document.getElementById("line-svg");
    var promises = [barSvg, lineSvg].filter(Boolean).map(svgToCanvas);

    Promise.all(promises).then(function (canvases) {
      setPdfProgress(40);

      var { jsPDF } = window.jspdf;
      var pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      var PW  = 210;  // A4 width  mm
      var PH  = 297;  // A4 height mm
      var MAR = 14;   // margin    mm
      var CW  = PW - MAR * 2;
      var y   = MAR;

      // --- Header bar
      pdf.setFillColor(6, 67, 158);
      pdf.rect(0, 0, PW, 18, "F");
      pdf.setTextColor(255, 255, 255);
      pdf.setFontSize(13);
      pdf.setFont("helvetica", "bold");
      pdf.text("NDMC VizHub  —  Analytics Report", MAR, 12);
      pdf.setFontSize(8);
      pdf.setFont("helvetica", "normal");
      pdf.text(new Date().toLocaleDateString("en-US", { year:"numeric", month:"long", day:"numeric" }), PW - MAR, 12, { align: "right" });
      y = 26;

      // --- Indicator title
      pdf.setTextColor(26, 35, 64);
      pdf.setFontSize(11);
      pdf.setFont("helvetica", "bold");
      var indName = window._currentIndicatorName || "Observation";
      pdf.text("Indicator: " + indName, MAR, y);
      y += 7;

      // --- Analysis description placeholder
      pdf.setFontSize(8.5);
      pdf.setFont("helvetica", "normal");
      pdf.setTextColor(100, 116, 139);
      var desc = "Analysis description and formula will appear here once linked to the indicator definition.";
      var lines = pdf.splitTextToSize(desc, CW);
      pdf.text(lines, MAR, y);
      y += lines.length * 4.5 + 4;

      setPdfProgress(60);

      // --- Bar chart image
      if (canvases[0]) {
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(9);
        pdf.setTextColor(26, 35, 64);
        pdf.text("Distribution by Location", MAR, y);
        y += 4;
        var bH = Math.min(canvases[0].height / canvases[0].width * CW, 90);
        pdf.addImage(canvases[0].toDataURL("image/png"), "PNG", MAR, y, CW, bH);
        y += bH + 6;
      }

      // --- Line chart image (new page if needed)
      if (canvases[1]) {
        var lH = Math.min(canvases[1].height / canvases[1].width * CW, 55);
        if (y + lH + 10 > PH - MAR) { pdf.addPage(); y = MAR; }
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(9);
        pdf.setTextColor(26, 35, 64);
        pdf.text("Trend Over Time", MAR, y);
        y += 4;
        pdf.addImage(canvases[1].toDataURL("image/png"), "PNG", MAR, y, CW, lH);
        y += lH + 8;
      }

      setPdfProgress(80);

      // --- Data table (top-10)
      var rows = (window._chartData && window._chartData.bar) ? window._chartData.bar.slice(0, 10) : [];
      if (rows.length) {
        if (y + rows.length * 6 + 14 > PH - MAR) { pdf.addPage(); y = MAR; }
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(9);
        pdf.setTextColor(26, 35, 64);
        pdf.text("Top Locations (by value)", MAR, y);
        y += 5;

        // Table header
        pdf.setFillColor(232, 240, 252);
        pdf.rect(MAR, y - 3.5, CW, 6, "F");
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(8);
        pdf.setTextColor(6, 67, 158);
        pdf.text("Location", MAR + 2, y);
        pdf.text("Value", MAR + CW - 2, y, { align: "right" });
        y += 4;

        pdf.setFont("helvetica", "normal");
        pdf.setTextColor(26, 35, 64);
        rows.forEach(function (row, i) {
          if (i % 2 === 0) {
            pdf.setFillColor(248, 250, 255);
            pdf.rect(MAR, y - 3.5, CW, 5.5, "F");
          }
          pdf.setFontSize(7.5);
          pdf.text(String(row.label || ""), MAR + 2, y);
          pdf.text(Number(row.value).toLocaleString(undefined, { maximumFractionDigits: 2 }), MAR + CW - 2, y, { align: "right" });
          y += 5.5;
        });
      }

      // --- Footer
      var totalPages = pdf.getNumberOfPages();
      for (var p = 1; p <= totalPages; p++) {
        pdf.setPage(p);
        pdf.setFontSize(7);
        pdf.setTextColor(148, 163, 184);
        pdf.text("Generated by NDMC VizHub  |  Ethiopian Public Health Institute", MAR, PH - 6);
        pdf.text("Page " + p + " of " + totalPages, PW - MAR, PH - 6, { align: "right" });
        pdf.setDrawColor(219, 232, 251);
        pdf.line(MAR, PH - 10, PW - MAR, PH - 10);
      }

      setPdfProgress(100);
      setTimeout(function () {
        pdf.save(name + "-report.pdf");
        hidePdfModal();
        toast("PDF report downloaded ✓");
      }, 300);

    }).catch(function (err) {
      console.error("VizTools PDF error:", err);
      hidePdfModal();
      toast("PDF export failed — see console.");
    });
  };

  // ── Zoom controls (delegate to window.chartZoom set by bar_chart.html) ─
  VizTools.zoomIn = function () {
    if (window.chartZoom) window.chartZoom.in();
    else toast("Zoom not available on this chart.");
  };
  VizTools.zoomOut = function () {
    if (window.chartZoom) window.chartZoom.out();
    else toast("Zoom not available on this chart.");
  };
  VizTools.zoomReset = function () {
    if (window.chartZoom) window.chartZoom.reset();
    else toast("Zoom not available on this chart.");
  };

  // ── Fullscreen ───────────────────────────────────────────────────────
  VizTools.toggleFullscreen = function () {
    var card    = document.getElementById("viz-card");
    var iconExp = document.getElementById("fs-icon-expand");
    var iconCol = document.getElementById("fs-icon-collapse");
    if (!card) return;

    var isFs = card.classList.contains("viz-fullscreen");

    if (!isFs) {
      card.classList.add("viz-fullscreen");
      document.body.style.overflow = "hidden";
      if (iconExp) iconExp.classList.add("hidden");
      if (iconCol) iconCol.classList.remove("hidden");
      // Redraw charts at new (full) size
      setTimeout(function () {
        if (window.buildCharts && window._chartData) {
          var d = window._chartData;
          window.buildCharts(
            d.bar.map(function (r) { return r.label; }),
            d.bar.map(function (r) { return r.value; }),
            d.line.map(function (r) { return r.year;  }),
            d.line.map(function (r) { return r.value; }),
            window._currentIndicatorName
          );
        }
      }, 80);
      toast("Fullscreen — press Esc or click again to exit");
    } else {
      card.classList.remove("viz-fullscreen");
      document.body.style.overflow = "";
      if (iconExp) iconExp.classList.remove("hidden");
      if (iconCol) iconCol.classList.add("hidden");
      setTimeout(function () {
        if (window.buildCharts && window._chartData) {
          var d = window._chartData;
          window.buildCharts(
            d.bar.map(function (r) { return r.label; }),
            d.bar.map(function (r) { return r.value; }),
            d.line.map(function (r) { return r.year;  }),
            d.line.map(function (r) { return r.value; }),
            window._currentIndicatorName
          );
        }
      }, 80);
    }
  };

  // ── Escape key exits fullscreen ──────────────────────────────────────
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      var card = document.getElementById("viz-card");
      if (card && card.classList.contains("viz-fullscreen")) {
        VizTools.toggleFullscreen();
      }
    }
  });

  // ── Copy shareable link ──────────────────────────────────────────────
  VizTools.copyLink = function () {
    var url = window.location.href;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(function () {
        toast("Link copied to clipboard ✓");
      }).catch(function () {
        _fallbackCopy(url);
      });
    } else {
      _fallbackCopy(url);
    }
  };

  function _fallbackCopy(text) {
    var ta       = document.createElement("textarea");
    ta.value     = text;
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      toast("Link copied ✓");
    } catch (e) {
      toast("Could not copy — please copy the URL manually.");
    }
    document.body.removeChild(ta);
  }

  // ── Expose globally ───────────────────────────────────────────────────
  global.VizTools = VizTools;

}(window));
