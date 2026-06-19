(function () {
  const DATA = window.WORLD_CUP_MODEL_DATA;
  const STORAGE_KEY = "worldcup-2026-forecast-v2";
  const OFFICIAL_REFRESH_KEY = "worldcup-2026-official-refresh-date";
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  if (!DATA) {
    document.getElementById("statusLine").textContent = "Model data file missing: worldcup_model_data.js";
    throw new Error("WORLD_CUP_MODEL_DATA is not loaded");
  }

  const ROUND_NAMES = {
    r32: "Round of 32",
    r16: "Round of 16",
    qf: "Quarterfinals",
    sf: "Semifinals",
    third: "Third Place",
    final: "Final"
  };
  const KNOCKOUT_ROUND_ORDER = ["r32", "r16", "qf", "sf", "third", "final"];

  let state = loadState();
  let model = {};

  normalizeState();
  applyOfficialScores(DATA.officialScores, false);
  bindGlobalEvents();
  render();

  function bindGlobalEvents() {
    document.querySelectorAll(".tab").forEach((button) => {
      button.addEventListener("click", () => {
        document.querySelectorAll(".tab").forEach((item) => item.classList.remove("active"));
        document.querySelectorAll(".section").forEach((item) => item.classList.remove("active"));
        button.classList.add("active");
        document.getElementById(button.dataset.tab).classList.add("active");
      });
    });

    document.getElementById("saveBtn").addEventListener("click", () => {
      saveState();
      flashButton("saveBtn", "Saved");
    });

    document.getElementById("autoBtn").addEventListener("click", async () => {
      await refreshOfficialScores({ buttonId: "autoBtn", maxAgeMs: ONE_DAY_MS, skippedLabel: "Using Latest" });
      autoPredictMissing();
      saveState();
      render();
      flashButton("autoBtn", "Filled");
    });

    document.getElementById("officialBtn").addEventListener("click", () => refreshOfficialScores({ buttonId: "officialBtn", force: true }));

    document.getElementById("resetBtn").addEventListener("click", () => {
      if (!confirm("Clear every prediction and actual result? Official scores will be reapplied from the model data file.")) return;
      state = freshState();
      applyOfficialScores(DATA.officialScores, false);
      saveState();
      render();
    });
  }

  function freshState() {
    return { groupScores: {}, knockoutScores: {}, actualGroupScores: {}, actualKnockoutScores: {}, officialUpdatedAt: null, officialRefreshCheckedAt: null };
  }

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch (error) {
      console.warn(error);
    }
    return freshState();
  }

  function normalizeState() {
    state.groupScores ||= {};
    state.knockoutScores ||= {};
    state.actualGroupScores ||= {};
    state.actualKnockoutScores ||= {};
    state.officialRefreshCheckedAt ||= null;
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function flashButton(id, text) {
    const button = document.getElementById(id);
    const original = button.textContent;
    button.textContent = text;
    setTimeout(() => { button.textContent = original; }, 900);
  }

  function scoreComplete(score) {
    return score && Number.isInteger(score.home) && Number.isInteger(score.away);
  }

  function getScore(collection, id) {
    return collection[id] || {};
  }

  function setScore(collection, id, side, rawValue) {
    const value = rawValue === "" ? null : Math.max(0, Number.parseInt(rawValue, 10));
    collection[id] = collection[id] || {};
    if (value === null || Number.isNaN(value)) delete collection[id][side];
    else collection[id][side] = value;
    if (!scoreComplete(collection[id])) delete collection[id].winner;
    saveState();
    render();
  }

  function scenarioScore(match, stage = "group") {
    const actualCollection = stage === "group" ? state.actualGroupScores : state.actualKnockoutScores;
    const predictionCollection = stage === "group" ? state.groupScores : state.knockoutScores;
    const actual = actualCollection[match.id];
    if (scoreComplete(actual)) return { ...actual, source: "actual" };
    const prediction = predictionCollection[match.id];
    if (scoreComplete(prediction)) return { ...prediction, source: "user" };
    return { ...predictScore(match.home, match.away, stage), source: "model" };
  }

  function actualScore(stage, id) {
    const collection = stage === "group" ? state.actualGroupScores : state.actualKnockoutScores;
    return collection[id] || {};
  }

  function teamStrength(team) {
    const data = DATA.teamData[team] || { rank: 80, form: 50, worldCup: 35, continental: 50 };
    const rankScore = clamp(104 - data.rank, 12, 100);
    const historical = historicalAdjustment(team);
    const live = liveAdjustment(team);
    const adaptive = adaptiveAdjustment(team);
    const weights = DATA.model.weights;
    return (rankScore * weights.rank) + (data.form * weights.form) + (data.worldCup * weights.worldCup) + (data.continental * weights.continental) + historical + live + adaptive;
  }

  function historicalAdjustment(team) {
    return DATA.historicalCalibration?.adjustments?.[team] || 0;
  }

  function liveAdjustment(team) {
    let adjustment = 0;
    DATA.groupMatches.forEach((match) => {
      const score = state.actualGroupScores[match.id];
      if (!scoreComplete(score) || (match.home !== team && match.away !== team)) return;
      const goalsFor = match.home === team ? score.home : score.away;
      const goalsAgainst = match.home === team ? score.away : score.home;
      const goalDiff = goalsFor - goalsAgainst;
      adjustment += goalDiff * DATA.model.liveGoalDiffWeight;
      if (goalDiff > 0) adjustment += DATA.model.liveWinBonus;
      else if (goalDiff < 0) adjustment -= DATA.model.liveWinBonus;
    });
    return clamp(adjustment, -DATA.model.liveAdjustmentCap, DATA.model.liveAdjustmentCap);
  }

  function adaptiveAdjustment(team) {
    const adaptive = DATA.model.adaptive;
    if (!adaptive?.enabled) return 0;
    let adjustment = 0;
    DATA.groupMatches.forEach((match) => {
      const actual = state.actualGroupScores[match.id];
      const predicted = DATA.baselineGroupPredictions?.[match.id];
      if (!scoreComplete(actual) || !scoreComplete(predicted)) return;
      const actualMargin = actual.home - actual.away;
      const predictedMargin = predicted.home - predicted.away;
      const surprise = actualMargin - predictedMargin;
      if (match.home === team) adjustment += surprise * adaptive.surpriseRate;
      if (match.away === team) adjustment -= surprise * adaptive.surpriseRate;
    });
    return clamp(adjustment, -adaptive.cap, adaptive.cap);
  }

  function predictScore(home, away, stage = "group") {
    if (!home || !away) return { home: null, away: null };
    let diff = teamStrength(home) - teamStrength(away);
    if (DATA.model.hostTeams.includes(home)) diff += DATA.model.hostAdvantage;
    if (DATA.model.hostTeams.includes(away)) diff -= DATA.model.hostAdvantage;
    if (stage !== "group") diff *= DATA.model.knockoutMultiplier;

    const abs = Math.abs(diff);
    let favoriteGoals = 1;
    let underdogGoals = 1;
    if (abs < 5) {
      favoriteGoals = stage === "group" ? 1 : 2;
      underdogGoals = 1;
    } else if (abs < 13) {
      favoriteGoals = 2;
      underdogGoals = 1;
    } else if (abs < 25) {
      favoriteGoals = 2;
      underdogGoals = 0;
    } else {
      favoriteGoals = 3;
      underdogGoals = abs > 36 ? 0 : 1;
    }
    return diff >= 0 ? { home: favoriteGoals, away: underdogGoals } : { home: underdogGoals, away: favoriteGoals };
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function scoreText(score) {
    return scoreComplete(score) ? `${score.home}-${score.away}` : "-";
  }

  function resultType(score) {
    if (!scoreComplete(score)) return "pending";
    if (score.home > score.away) return "home";
    if (score.home < score.away) return "away";
    return "draw";
  }

  function gradePrediction(predicted, actual) {
    if (!scoreComplete(actual)) return { label: "Awaiting actual result", className: "" };
    if (!scoreComplete(predicted)) return { label: "No prediction entered", className: "wrong" };
    const sameTieWinner = predicted.home !== predicted.away || !actual.winner || predicted.winner === actual.winner;
    if (predicted.home === actual.home && predicted.away === actual.away && sameTieWinner) {
      return { label: "Completely correct", className: "exact" };
    }
    if (resultType(predicted) !== resultType(actual)) {
      return { label: "Completely wrong", className: "wrong" };
    }
    const predictedDiff = predicted.home - predicted.away;
    const actualDiff = actual.home - actual.away;
    if (predictedDiff === actualDiff) {
      return { label: "Correct winner/draw and correct goal difference", className: "diff" };
    }
    return { label: "Correct winner/draw, different goal difference", className: "result" };
  }

  function formatSigned(value, digits = 1) {
    const rounded = Number(value || 0).toFixed(digits);
    return `${value >= 0 ? "+" : ""}${rounded}`;
  }

  function reviewPrediction(stage, match) {
    const stored = stage === "group" ? state.groupScores[match.id] : state.knockoutScores[match.id];
    if (scoreComplete(stored)) return { ...stored, source: "user" };
    if (stage === "group") {
      const baseline = DATA.baselineGroupPredictions?.[match.id];
      if (scoreComplete(baseline)) return { ...baseline, source: "model baseline" };
    }
    if (match.home && match.away) return { ...predictScore(match.home, match.away, stage), source: "current model" };
    return { source: "none" };
  }

  function matchAdjustmentSignal(match, predicted, actual, stage) {
    if (stage !== "group" || !scoreComplete(predicted) || !scoreComplete(actual)) return null;
    const actualMargin = actual.home - actual.away;
    const predictedMargin = predicted.home - predicted.away;
    const surprise = actualMargin - predictedMargin;
    let liveHome = actualMargin * DATA.model.liveGoalDiffWeight;
    if (actualMargin > 0) liveHome += DATA.model.liveWinBonus;
    else if (actualMargin < 0) liveHome -= DATA.model.liveWinBonus;
    const adaptive = DATA.model.adaptive || {};
    const adaptiveHome = adaptive.enabled ? clamp(surprise * adaptive.surpriseRate, -adaptive.cap, adaptive.cap) : 0;
    const home = liveHome + adaptiveHome;
    return { home, away: -home, surprise };
  }

  function completedPredictionReviews() {
    const rows = [];
    DATA.groupMatches.forEach((match) => {
      const actual = actualScore("group", match.id);
      if (!scoreComplete(actual)) return;
      const predicted = reviewPrediction("group", match);
      const predictedMargin = scoreComplete(predicted) ? predicted.home - predicted.away : null;
      const actualMargin = actual.home - actual.away;
      rows.push({
        stage: "Group",
        match,
        predicted,
        actual,
        grade: gradePrediction(predicted, actual),
        marginError: predictedMargin === null ? null : actualMargin - predictedMargin,
        signal: matchAdjustmentSignal(match, predicted, actual, "group")
      });
    });
    KNOCKOUT_ROUND_ORDER.flatMap((round) => model.knockout.rounds[round] || []).forEach((match) => {
      const actual = actualScore("knockout", match.id);
      if (!scoreComplete(actual)) return;
      const predicted = reviewPrediction("knockout", match);
      const predictedMargin = scoreComplete(predicted) ? predicted.home - predicted.away : null;
      const actualMargin = actual.home - actual.away;
      rows.push({
        stage: ROUND_NAMES[match.round] || "Knockout",
        match,
        predicted,
        actual,
        grade: gradePrediction(predicted, actual),
        marginError: predictedMargin === null ? null : actualMargin - predictedMargin,
        signal: matchAdjustmentSignal(match, predicted, actual, "knockout")
      });
    });
    return rows;
  }

  function baseStats(team, group, seed) {
    return { team, group, seed, pld: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0 };
  }

  function calculateGroup(group) {
    const teams = DATA.groups[group];
    const rows = new Map(teams.map((team, index) => [team, baseStats(team, group, index + 1)]));
    DATA.groupMatches.filter((match) => match.group === group).forEach((match) => {
      const score = scenarioScore(match, "group");
      const home = rows.get(match.home);
      const away = rows.get(match.away);
      home.pld += 1;
      away.pld += 1;
      home.gf += score.home;
      home.ga += score.away;
      away.gf += score.away;
      away.ga += score.home;
      if (score.home > score.away) {
        home.w += 1;
        away.l += 1;
        home.pts += 3;
      } else if (score.home < score.away) {
        away.w += 1;
        home.l += 1;
        away.pts += 3;
      } else {
        home.d += 1;
        away.d += 1;
        home.pts += 1;
        away.pts += 1;
      }
    });
    rows.forEach((row) => { row.gd = row.gf - row.ga; });
    return Array.from(rows.values()).sort((a, b) => compareTeams(a, b, group));
  }

  function compareTeams(a, b, group) {
    if (b.pts !== a.pts) return b.pts - a.pts;
    const head = headToHead([a.team, b.team], group);
    const ha = head.get(a.team);
    const hb = head.get(b.team);
    if (hb.pts !== ha.pts) return hb.pts - ha.pts;
    if (hb.gd !== ha.gd) return hb.gd - ha.gd;
    if (hb.gf !== ha.gf) return hb.gf - ha.gf;
    if (b.gd !== a.gd) return b.gd - a.gd;
    if (b.gf !== a.gf) return b.gf - a.gf;
    return a.seed - b.seed;
  }

  function headToHead(teamNames, group) {
    const table = new Map(teamNames.map((team) => [team, { pts: 0, gf: 0, ga: 0, gd: 0 }]));
    DATA.groupMatches
      .filter((match) => match.group === group && teamNames.includes(match.home) && teamNames.includes(match.away))
      .forEach((match) => {
        const score = scenarioScore(match, "group");
        const home = table.get(match.home);
        const away = table.get(match.away);
        home.gf += score.home;
        home.ga += score.away;
        away.gf += score.away;
        away.ga += score.home;
        if (score.home > score.away) home.pts += 3;
        else if (score.home < score.away) away.pts += 3;
        else {
          home.pts += 1;
          away.pts += 1;
        }
      });
    table.forEach((row) => { row.gd = row.gf - row.ga; });
    return table;
  }

  function compareThirds(a, b) {
    if (b.pts !== a.pts) return b.pts - a.pts;
    if (b.gd !== a.gd) return b.gd - a.gd;
    if (b.gf !== a.gf) return b.gf - a.gf;
    return a.seed - b.seed;
  }

  function buildModel() {
    const tables = {};
    Object.keys(DATA.groups).forEach((group) => { tables[group] = calculateGroup(group); });
    const qualified = [];
    const thirdRankings = Object.keys(DATA.groups)
      .map((group) => ({ ...tables[group][2], place: 3 }))
      .sort(compareThirds);

    Object.keys(DATA.groups).forEach((group) => {
      qualified.push({ ...tables[group][0], place: 1 });
      qualified.push({ ...tables[group][1], place: 2 });
    });
    thirdRankings.slice(0, 8).forEach((row) => qualified.push(row));

    const thirdAssignments = assignThirdSlots(thirdRankings.slice(0, 8));
    const knockout = buildKnockout(tables, thirdAssignments);
    const champion = knockout.results.get(104)?.winner || null;
    const completedGroupMatches = DATA.groupMatches.filter((match) => scoreComplete(state.groupScores[match.id])).length;
    const actualGroupMatches = DATA.groupMatches.filter((match) => scoreComplete(state.actualGroupScores[match.id])).length;

    return { tables, completedGroupMatches, actualGroupMatches, qualified, thirdRankings, thirdAssignments, knockout, champion };
  }

  function assignThirdSlots(qualifiedThirds) {
    const groups = qualifiedThirds.map((row) => row.group);
    const thirdSlots = DATA.r32.filter((match) => match.b.type === "third").map((match) => ({
      matchId: match.id,
      candidates: match.b.groups.filter((group) => groups.includes(group))
    }));
    const ordered = [...thirdSlots].sort((a, b) => a.candidates.length - b.candidates.length || a.matchId - b.matchId);
    const rankingIndex = new Map(qualifiedThirds.map((row, index) => [row.group, index]));

    function search(slotIndex, used, assignment) {
      if (slotIndex === ordered.length) return assignment;
      const slot = ordered[slotIndex];
      const candidates = slot.candidates
        .filter((group) => !used.has(group))
        .sort((a, b) => rankingIndex.get(a) - rankingIndex.get(b));
      for (const group of candidates) {
        const nextUsed = new Set(used);
        nextUsed.add(group);
        const result = search(slotIndex + 1, nextUsed, { ...assignment, [slot.matchId]: group });
        if (result) return result;
      }
      return null;
    }

    return search(0, new Set(), {}) || {};
  }

  function buildKnockout(tables, thirdAssignments) {
    const results = new Map();
    const rounds = {};
    rounds.r32 = DATA.r32.map((match) => resolveMatch(match, tables, thirdAssignments, results));
    addRoundResults(rounds.r32, results);
    KNOCKOUT_ROUND_ORDER.filter((round) => round !== "r32").forEach((round) => {
      const matches = DATA.nextRounds[round] || [];
      rounds[round] = matches.map((match) => resolveMatch(match, tables, thirdAssignments, results));
      addRoundResults(rounds[round], results);
    });
    return { rounds, results };
  }

  function addRoundResults(matches, results) {
    matches.forEach((match) => {
      if (!match.home || !match.away) return;
      const score = scenarioScore(match, "knockout");
      let winner = null;
      if (score.home > score.away) winner = match.home;
      if (score.away > score.home) winner = match.away;
      if (score.home === score.away && score.winner) winner = score.winner;
      if (!winner && score.home === score.away) winner = teamStrength(match.home) >= teamStrength(match.away) ? match.home : match.away;
      if (!winner) return;
      results.set(match.id, { winner, loser: winner === match.home ? match.away : match.home });
    });
  }

  function resolveMatch(match, tables, thirdAssignments, results) {
    return {
      id: match.id,
      home: resolveSlot(match.a, tables, thirdAssignments, results, match.id),
      away: resolveSlot(match.b, tables, thirdAssignments, results, match.id),
      homeLabel: slotLabel(match.a),
      awayLabel: slotLabel(match.b)
    };
  }

  function resolveSlot(slot, tables, thirdAssignments, results, matchId) {
    if (slot.type === "rank") return tables[slot.group][slot.rank - 1].team;
    if (slot.type === "third") {
      const group = thirdAssignments[matchId];
      return group ? tables[group][2].team : null;
    }
    if (slot.type === "winner") return results.get(slot.match)?.winner || null;
    if (slot.type === "loser") return results.get(slot.match)?.loser || null;
    return null;
  }

  function slotLabel(slot) {
    if (slot.type === "rank") return `${slot.rank === 1 ? "Winner" : "Runner-up"} Group ${slot.group}`;
    if (slot.type === "third") return `3rd Group ${slot.groups.join("/")}`;
    if (slot.type === "winner") return `Winner Match ${slot.match}`;
    if (slot.type === "loser") return `Loser Match ${slot.match}`;
    return "TBD";
  }

  function render() {
    model = buildModel();
    renderStatusLine();
    renderMetrics();
    renderGroups();
    renderQualified();
    renderKnockout();
    renderRatings();
    renderRules();
  }

  function renderStatusLine() {
    const officialCount = Object.keys(DATA.officialScores.group || {}).length + Object.keys(DATA.officialScores.knockout || {}).length;
    const generated = DATA.generatedAt ? new Date(DATA.generatedAt).toLocaleString() : "unknown";
    document.getElementById("statusLine").textContent = `Model data generated ${generated}. Official scores in data file: ${officialCount}.`;
  }

  function renderMetrics() {
    const knockoutPredictions = Object.values(state.knockoutScores).filter(scoreComplete).length;
    const grades = predictionGrades();
    document.getElementById("metrics").innerHTML = [
      metric("User predictions", `${model.completedGroupMatches + knockoutPredictions} entered`),
      metric("Actual results", `${model.actualGroupMatches + grades.actualKnockout} recorded`),
      metric("Checked accuracy", `${grades.correctish} / ${grades.checked}`),
      metric("Exact / wrong", `${grades.exact} exact, ${grades.wrong} wrong`),
      metric("Projected champion", model.champion || "TBD")
    ].join("");
  }

  function metric(label, value) {
    return `<article class="metric"><span>${label}</span><strong>${value}</strong></article>`;
  }

  function predictionGrades() {
    const counts = { checked: 0, correctish: 0, actualKnockout: 0, exact: 0, diff: 0, result: 0, wrong: 0 };
    completedPredictionReviews().forEach((row) => {
      counts.checked += 1;
      if (row.stage !== "Group") counts.actualKnockout += 1;
      if (row.grade.className !== "wrong") counts.correctish += 1;
      if (counts[row.grade.className] !== undefined) counts[row.grade.className] += 1;
    });
    return counts;
  }

  function renderGroups() {
    document.getElementById("groups").innerHTML = `${renderPredictionReview()}<div class="groups">${Object.keys(DATA.groups).map(renderGroup).join("")}</div>`;
    bindGroupInputs();
  }

  function renderPredictionReview() {
    const rows = completedPredictionReviews();
    if (!rows.length) {
      return `
        <article class="wide-panel prediction-review">
          <div class="panel-head">
            <div>
              <h2>Completed Match Prediction Review</h2>
              <p>No completed matches are available yet. Once official scores arrive, this panel compares the stored prediction with the actual result.</p>
            </div>
          </div>
        </article>
      `;
    }
    const grades = predictionGrades();
    return `
      <article class="wide-panel prediction-review">
        <div class="panel-head">
          <div>
            <h2>Completed Match Prediction Review</h2>
            <p>For blank user inputs, review uses the generated model baseline so already-played matches can still be evaluated. The margin error feeds the adaptive correction for later predictions.</p>
          </div>
        </div>
        <div class="review-summary">
          <span class="grade exact">Exact ${grades.exact}</span>
          <span class="grade diff">Right GD ${grades.diff}</span>
          <span class="grade result">Right result ${grades.result}</span>
          <span class="grade wrong">Wrong ${grades.wrong}</span>
        </div>
        <div class="review-table-wrap">
          <table class="review-table">
            <thead>
              <tr><th>Match</th><th>Prediction</th><th>Actual</th><th>Grade</th><th>Margin error</th><th>Next-model signal</th></tr>
            </thead>
            <tbody>
              ${rows.map((row) => {
                const signal = row.signal ? `${row.match.home} ${formatSigned(row.signal.home)} / ${row.match.away} ${formatSigned(row.signal.away)}` : "N/A";
                return `
                  <tr>
                    <td>${row.stage} ${row.match.officialMatchNumber || row.match.id}: ${row.match.home || row.match.homeLabel} vs ${row.match.away || row.match.awayLabel}</td>
                    <td>${scoreText(row.predicted)} <span>${row.predicted.source}</span></td>
                    <td>${scoreText(row.actual)}</td>
                    <td><span class="grade ${row.grade.className}">${row.grade.label}</span></td>
                    <td>${row.marginError === null ? "N/A" : formatSigned(row.marginError, 0)}</td>
                    <td>${signal}</td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </article>
    `;
  }

  function renderGroup(group) {
    const table = model.tables[group];
    const matches = DATA.groupMatches.filter((match) => match.group === group);
    return `
      <article class="group-card">
        <div class="group-head">
          <h2>Group ${group}</h2>
          <span class="badge">${group}</span>
        </div>
        <table>
          <thead>
            <tr><th>#</th><th>Team</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GF</th><th>GA</th><th>GD</th><th>Pts</th></tr>
          </thead>
          <tbody>
            ${table.map((row, index) => `
              <tr class="${index < 2 ? "qualified" : index === 2 && model.thirdRankings.slice(0, 8).some((third) => third.group === group) ? "third-good" : ""}">
                <td>${index + 1}</td><td>${row.team}</td><td>${row.pld}</td><td>${row.w}</td><td>${row.d}</td><td>${row.l}</td><td>${row.gf}</td><td>${row.ga}</td><td>${row.gd}</td><td>${row.pts}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
        <div class="matches">
          ${matches.map((match) => renderGroupMatch(match)).join("")}
        </div>
      </article>
    `;
  }

  function renderGroupMatch(match) {
    const score = getScore(state.groupScores, match.id);
    const actual = actualScore("group", match.id);
    const modelScore = predictScore(match.home, match.away, "group");
    const review = reviewPrediction("group", match);
    const grade = gradePrediction(review, actual);
    const activeScore = scenarioScore(match, "group");
    return `
      <div class="match">
        <strong>${match.home}</strong>
        <input inputmode="numeric" min="0" type="number" value="${score.home ?? ""}" data-kind="group" data-id="${match.id}" data-side="home" aria-label="${match.home} goals against ${match.away}">
        <span>:</span>
        <input inputmode="numeric" min="0" type="number" value="${score.away ?? ""}" data-kind="group" data-id="${match.id}" data-side="away" aria-label="${match.away} goals against ${match.home}">
        <strong class="right">${match.away}</strong>
        <div class="match-meta">
          <span>${match.matchday} - Group ${match.group}${match.officialMatchNumber ? ` - FIFA match ${match.officialMatchNumber}` : ""}</span>
          <span>Model ${scoreText(modelScore)} - review ${scoreText(review)} (${review.source}) - table uses ${activeScore.source}</span>
        </div>
        <div class="actual-row">
          <span>Actual result</span>
          <label>${match.home}<input inputmode="numeric" min="0" type="number" value="${actual.home ?? ""}" data-kind="actual-group" data-id="${match.id}" data-side="home" aria-label="Actual ${match.home} goals"></label>
          <label>${match.away}<input inputmode="numeric" min="0" type="number" value="${actual.away ?? ""}" data-kind="actual-group" data-id="${match.id}" data-side="away" aria-label="Actual ${match.away} goals"></label>
        </div>
        <div class="grade ${grade.className}">${grade.label}</div>
      </div>
    `;
  }

  function bindGroupInputs() {
    document.querySelectorAll("[data-kind='group']").forEach((input) => {
      input.addEventListener("change", (event) => setScore(state.groupScores, event.target.dataset.id, event.target.dataset.side, event.target.value));
    });
    document.querySelectorAll("[data-kind='actual-group']").forEach((input) => {
      input.addEventListener("change", (event) => setScore(state.actualGroupScores, event.target.dataset.id, event.target.dataset.side, event.target.value));
    });
  }

  function renderQualified() {
    document.getElementById("qualified").innerHTML = `
      <article class="wide-panel">
        <div class="panel-head">
          <div>
            <h2>Projected Next Stage</h2>
            <p>The top two in each group qualify automatically. The best eight third-place teams also advance. Actual results override predictions as you enter them.</p>
          </div>
        </div>
        <div class="qualified-list">
          ${model.qualified.map((row) => `<div class="pill"><strong>${row.team}</strong><span>${row.place === 3 ? "3rd" : row.place === 1 ? "1st" : "2nd"} Group ${row.group}</span></div>`).join("")}
        </div>
      </article>
      <article class="wide-panel">
        <div class="panel-head">
          <div>
            <h2>Third-place Ranking</h2>
            <p>Ranking uses points, goal difference, goals scored, then seed order as a placeholder for fair-play and FIFA ranking.</p>
          </div>
        </div>
        <div class="third-list">
          ${model.thirdRankings.map((row, index) => `<div class="pill"><strong>${index + 1}. ${row.team}</strong><span>Group ${row.group}, ${row.pts} pts, GD ${row.gd}</span></div>`).join("")}
        </div>
      </article>
    `;
  }

  function renderKnockout() {
    document.getElementById("knockout").innerHTML = `
      <div class="champion">
        <div>
          <span>Projected champion</span>
          <h2>${model.champion || "Waiting for final projection"}</h2>
        </div>
        <button type="button" onclick="document.querySelector('[data-tab=knockout]').scrollIntoView({behavior: 'smooth'})">Bracket</button>
      </div>
      ${KNOCKOUT_ROUND_ORDER.map((round) => renderRound(round, model.knockout.rounds[round] || [])).join("")}
    `;
    bindKnockoutInputs();
  }

  function renderRound(round, matches) {
    const completed = matches.filter((match) => model.knockout.results.has(match.id)).length;
    return `
      <section class="knockout-round">
        <div class="round-title">
          <h2>${ROUND_NAMES[round]}</h2>
          <span>${completed} / ${matches.length}</span>
        </div>
        <div class="ko-grid">
          ${matches.map((match) => renderKnockoutMatch(match)).join("")}
        </div>
      </section>
    `;
  }

  function renderKnockoutMatch(match) {
    const score = getScore(state.knockoutScores, match.id);
    const actual = actualScore("knockout", match.id);
    const modelScore = match.home && match.away ? predictScore(match.home, match.away, "knockout") : {};
    const locked = !match.home || !match.away;
    const result = model.knockout.results.get(match.id);
    const tied = scoreComplete(score) && score.home === score.away;
    const actualTied = scoreComplete(actual) && actual.home === actual.away;
    const review = reviewPrediction("knockout", match);
    const grade = gradePrediction(review, actual);
    return `
      <article class="ko-card ${locked ? "locked" : ""}">
        <h3>Match ${match.id}</h3>
        <div class="match">
          <strong>${match.home || match.homeLabel}</strong>
          <input ${locked ? "disabled" : ""} inputmode="numeric" min="0" type="number" value="${score.home ?? ""}" data-kind="ko" data-id="${match.id}" data-side="home" aria-label="${match.home || match.homeLabel} goals">
          <span>:</span>
          <input ${locked ? "disabled" : ""} inputmode="numeric" min="0" type="number" value="${score.away ?? ""}" data-kind="ko" data-id="${match.id}" data-side="away" aria-label="${match.away || match.awayLabel} goals">
          <strong class="right">${match.away || match.awayLabel}</strong>
          ${tied ? `
            <select data-kind="winner" data-id="${match.id}" aria-label="Tie winner for match ${match.id}">
              <option value="">Select winner after extra time or penalties</option>
              <option ${score.winner === match.home ? "selected" : ""}>${match.home}</option>
              <option ${score.winner === match.away ? "selected" : ""}>${match.away}</option>
            </select>
          ` : ""}
          <div class="match-meta">
            <span>Model ${scoreText(modelScore)} - review ${scoreText(review)} (${review.source})</span>
            <span>Active winner from ${scoreComplete(actual) ? "actual" : scoreComplete(score) ? "user" : "model"}</span>
          </div>
          <div class="actual-row">
            <span>Actual result</span>
            <label>${match.home || match.homeLabel}<input ${locked ? "disabled" : ""} inputmode="numeric" min="0" type="number" value="${actual.home ?? ""}" data-kind="actual-ko" data-id="${match.id}" data-side="home" aria-label="Actual ${match.home || match.homeLabel} goals"></label>
            <label>${match.away || match.awayLabel}<input ${locked ? "disabled" : ""} inputmode="numeric" min="0" type="number" value="${actual.away ?? ""}" data-kind="actual-ko" data-id="${match.id}" data-side="away" aria-label="Actual ${match.away || match.awayLabel} goals"></label>
          </div>
          ${actualTied ? `
            <select data-kind="actual-winner" data-id="${match.id}" aria-label="Actual tie winner for match ${match.id}">
              <option value="">Select actual winner after extra time or penalties</option>
              <option ${actual.winner === match.home ? "selected" : ""}>${match.home}</option>
              <option ${actual.winner === match.away ? "selected" : ""}>${match.away}</option>
            </select>
          ` : ""}
          <div class="grade ${grade.className}">${grade.label}</div>
        </div>
        <div class="${result ? "winner" : "note"}">${result ? `Projected winner: ${result.winner}` : locked ? "Waiting for earlier result" : "Prediction needed"}</div>
      </article>
    `;
  }

  function bindKnockoutInputs() {
    document.querySelectorAll("[data-kind='ko']").forEach((input) => {
      input.addEventListener("change", (event) => setScore(state.knockoutScores, Number(event.target.dataset.id), event.target.dataset.side, event.target.value));
    });
    document.querySelectorAll("[data-kind='actual-ko']").forEach((input) => {
      input.addEventListener("change", (event) => setScore(state.actualKnockoutScores, Number(event.target.dataset.id), event.target.dataset.side, event.target.value));
    });
    document.querySelectorAll("[data-kind='winner']").forEach((select) => {
      select.addEventListener("change", (event) => {
        const id = Number(event.target.dataset.id);
        state.knockoutScores[id] = state.knockoutScores[id] || {};
        if (event.target.value) state.knockoutScores[id].winner = event.target.value;
        else delete state.knockoutScores[id].winner;
        saveState();
        render();
      });
    });
    document.querySelectorAll("[data-kind='actual-winner']").forEach((select) => {
      select.addEventListener("change", (event) => {
        const id = Number(event.target.dataset.id);
        state.actualKnockoutScores[id] = state.actualKnockoutScores[id] || {};
        if (event.target.value) state.actualKnockoutScores[id].winner = event.target.value;
        else delete state.actualKnockoutScores[id].winner;
        saveState();
        render();
      });
    });
  }

  function renderRatings() {
    const teams = Object.keys(DATA.teamData).sort((a, b) => teamStrength(b) - teamStrength(a));
    const calibration = DATA.historicalCalibration || {};
    document.getElementById("ratings").innerHTML = `
      <article class="wide-panel">
        <div class="panel-head">
          <div>
            <h2>Prediction Model</h2>
            <p>The model coefficients and team inputs come from worldcup_model.py. Historical calibration used ${calibration.usedMatches || 0} relevant matches from ${calibration.sourceMatchesFetched || 0} fetched matches, with effective weight ${calibration.effectiveMatchWeight || 0} after recency decay.</p>
          </div>
        </div>
        ${renderSimulation()}
        <div class="rating-grid">
          ${teams.map((team) => {
            const data = DATA.teamData[team];
            const history = calibration.teamStats?.[team] || {};
            return `
              <article class="rating-card">
                <h3>${team}</h3>
                <dl>
                  <dt>Strength</dt><dd>${teamStrength(team).toFixed(1)}</dd>
                  <dt>Historical</dt><dd>${historicalAdjustment(team).toFixed(1)}</dd>
                  <dt>Weighted PPG</dt><dd>${(history.weightedPpg || 0).toFixed(2)}</dd>
                  <dt>Weighted GD</dt><dd>${(history.weightedGdPerMatch || 0).toFixed(2)}</dd>
                  <dt>Adaptive</dt><dd>${adaptiveAdjustment(team).toFixed(1)}</dd>
                  <dt>FIFA rank</dt><dd>${data.rank}</dd>
                  <dt>Recent form</dt><dd>${data.form}</dd>
                  <dt>World Cup</dt><dd>${data.worldCup}</dd>
                  <dt>Continental</dt><dd>${data.continental}</dd>
                </dl>
                <p class="note">${data.note}</p>
              </article>
            `;
          }).join("")}
        </div>
      </article>
      `;
    }

  function renderSimulation() {
    const simulation = DATA.monteCarlo;
    if (!simulation?.championProbabilities?.length) return "";
    return `
      <article class="wide-panel sub-panel">
        <div class="panel-head">
          <div>
            <h2>Monte Carlo Champion Probabilities</h2>
            <p>${simulation.runs} simulations using official scores already played and Poisson scoring for future matches.</p>
          </div>
        </div>
        <div class="qualified-list">
          ${simulation.championProbabilities.slice(0, 12).map((row) => `<div class="pill"><strong>${row.team}</strong><span>${Math.round(row.probability * 1000) / 10}%</span></div>`).join("")}
        </div>
      </article>
    `;
  }

  function renderRules() {
    document.getElementById("rules").innerHTML = `
      <article class="wide-panel">
        <div class="panel-head">
          <div>
            <h2>Rules Used</h2>
            <p>48 teams, 12 groups of four, three group matches per team, 104 matches total.</p>
          </div>
        </div>
        <p class="note">Group points are 3 for a win, 1 for a draw, 0 for a loss. Group ranking uses head-to-head points, head-to-head goal difference, head-to-head goals, overall goal difference, overall goals, then seed order as the fallback. The official later fallbacks are fair-play score and FIFA ranking.</p>
        <p class="note">Actual scores from FIFA's official API override user predictions. Blank future matches use the external model data, historical calibration, live-strength adjustment, and adaptive correction from actual-minus-predicted margin.</p>
        <p class="note">Prediction grades are exact score, correct winner/draw plus goal difference, correct winner/draw with different goal difference, or completely wrong.</p>
        <p class="note source">Official score endpoint discovered from FIFA's own site bundle: <a href="${DATA.officialApi.matchesUrl}" target="_blank" rel="noreferrer">FIFA calendar matches API</a>.</p>
      </article>
    `;
  }

  function autoPredictMissing() {
    DATA.groupMatches.forEach((match) => {
      if (!scoreComplete(state.actualGroupScores[match.id])) {
        state.groupScores[match.id] = predictScore(match.home, match.away, "group");
      }
    });
    render();
    ["r32", "r16", "qf", "sf", "third", "final"].forEach((round) => {
      (model.knockout.rounds[round] || []).forEach((match) => {
        if (!match.home || !match.away || scoreComplete(state.actualKnockoutScores[match.id])) return;
        state.knockoutScores[match.id] = predictScore(match.home, match.away, "knockout");
      });
      render();
    });
  }

  function applyOfficialScores(scores, persist = true) {
    if (!scores) return 0;
    let changed = 0;
    Object.entries(scores.group || {}).forEach(([id, score]) => {
      if (scoreComplete(score) && !sameScore(state.actualGroupScores[id], score)) {
        state.actualGroupScores[id] = score;
        changed += 1;
      }
    });
    Object.entries(scores.knockout || {}).forEach(([id, score]) => {
      if (scoreComplete(score) && !sameScore(state.actualKnockoutScores[id], score)) {
        state.actualKnockoutScores[id] = score;
        changed += 1;
      }
    });
    if (changed) state.officialUpdatedAt = new Date().toISOString();
    if (persist) saveState();
    return changed;
  }

  function sameScore(a, b) {
    if (!scoreComplete(a) || !scoreComplete(b)) return false;
    return a.home === b.home && a.away === b.away && (a.winner || null) === (b.winner || null);
  }

  async function refreshOfficialScores(options = {}) {
    const { buttonId = "officialBtn", force = false, maxAgeMs = 0, skippedLabel = "Checked Today" } = options;
    const lastChecked = Number(localStorage.getItem(OFFICIAL_REFRESH_KEY) || 0);
    if (!force && maxAgeMs && Date.now() - lastChecked < maxAgeMs) {
      flashButton(buttonId, skippedLabel);
      return { skipped: true, changed: 0 };
    }

    const button = document.getElementById(buttonId);
    const original = button.textContent;
    button.disabled = true;
    button.textContent = "Checking...";
    if (!force && maxAgeMs) {
      const now = new Date().toISOString();
      state.officialRefreshCheckedAt = now;
      localStorage.setItem(OFFICIAL_REFRESH_KEY, String(Date.now()));
      saveState();
    }
    try {
      const response = await fetch(DATA.officialApi.matchesUrl, { cache: "no-store" });
      if (!response.ok) throw new Error(`FIFA API returned ${response.status}`);
      const payload = await response.json();
      const officialScores = parseOfficialScores(payload.Results || []);
      const changed = applyOfficialScores(officialScores);
      state.officialRefreshCheckedAt = new Date().toISOString();
      localStorage.setItem(OFFICIAL_REFRESH_KEY, String(Date.now()));
      saveState();
      render();
      button.textContent = changed ? `Updated ${changed}` : "No Changes";
      return { skipped: false, changed };
    } catch (error) {
      console.warn(error);
      button.textContent = "Use Python updater";
      document.getElementById("statusLine").textContent = "Browser could not refresh FIFA directly. Run: python3 worldcup_model.py --refresh, or rely on the daily GitHub Action.";
      return { skipped: false, changed: 0, error };
    } finally {
      setTimeout(() => {
        button.disabled = false;
        button.textContent = original;
      }, 1600);
    }
  }

  function parseOfficialScores(matches) {
    const group = {};
    const knockout = {};
    const groupByPair = new Map();
    DATA.groupMatches.forEach((match) => {
      groupByPair.set(`${canonical(match.home)}|${canonical(match.away)}`, match);
      groupByPair.set(`${canonical(match.away)}|${canonical(match.home)}`, { ...match, reversed: true });
    });

    matches.forEach((match) => {
      const score = scoreFromOfficial(match);
      if (!scoreComplete(score)) return;
      const matchNumber = Number(match.MatchNumber);
      const home = canonical(teamName(match.Home));
      const away = canonical(teamName(match.Away));
      if (matchNumber >= 73 && matchNumber <= 104) {
        knockout[matchNumber] = { ...score, winner: winnerFromOfficial(match) };
        return;
      }
      const appMatch = groupByPair.get(`${home}|${away}`);
      if (!appMatch) return;
      group[appMatch.id] = appMatch.reversed ? { home: score.away, away: score.home } : score;
    });

    return { group, knockout };
  }

  function scoreFromOfficial(match) {
    const home = firstNumber(match.HomeTeamScore, match.Home?.Score);
    const away = firstNumber(match.AwayTeamScore, match.Away?.Score);
    return Number.isInteger(home) && Number.isInteger(away) ? { home, away } : {};
  }

  function firstNumber(...values) {
    for (const value of values) {
      if (Number.isInteger(value)) return value;
      if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
    }
    return null;
  }

  function winnerFromOfficial(match) {
    if (!match.Winner) return null;
    if (match.Winner === match.Home?.IdTeam) return canonical(teamName(match.Home));
    if (match.Winner === match.Away?.IdTeam) return canonical(teamName(match.Away));
    return null;
  }

  function teamName(team) {
    if (!team) return "";
    const names = team.TeamName || team.Name || [];
    const english = names.find((item) => item.Locale === "en-GB" || item.Locale === "en");
    return english?.Description || names[0]?.Description || team.ShortClubName || "";
  }

  function canonical(name) {
    const key = String(name || "").trim().toLowerCase();
    return DATA.aliases[key] || name;
  }
})();
