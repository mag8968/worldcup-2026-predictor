#!/usr/bin/env python3
import argparse
import json
import math
import random
import sys
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path


OFFICIAL_MATCHES_URL = (
    "https://api.fifa.com/api/v3/calendar/matches"
    "?language=en&count=500&idCompetition=17&idSeason=285023"
)
HISTORICAL_MATCHES_URL = "https://api.fifa.com/api/v3/calendar/matches"

GROUPS = {
    "A": ["Mexico", "South Africa", "South Korea", "Czech Republic"],
    "B": ["Canada", "Bosnia and Herzegovina", "Qatar", "Switzerland"],
    "C": ["Brazil", "Morocco", "Haiti", "Scotland"],
    "D": ["United States", "Paraguay", "Australia", "Turkey"],
    "E": ["Germany", "Curacao", "Ivory Coast", "Ecuador"],
    "F": ["Netherlands", "Japan", "Sweden", "Tunisia"],
    "G": ["Belgium", "Egypt", "Iran", "New Zealand"],
    "H": ["Spain", "Cape Verde", "Saudi Arabia", "Uruguay"],
    "I": ["France", "Senegal", "Iraq", "Norway"],
    "J": ["Argentina", "Algeria", "Austria", "Jordan"],
    "K": ["Portugal", "DR Congo", "Uzbekistan", "Colombia"],
    "L": ["England", "Croatia", "Ghana", "Panama"],
}

GROUP_PAIRINGS = [
    (0, 1, "Matchday 1"),
    (2, 3, "Matchday 1"),
    (0, 2, "Matchday 2"),
    (3, 1, "Matchday 2"),
    (3, 0, "Matchday 3"),
    (1, 2, "Matchday 3"),
]

TEAM_DATA = {
    "Mexico": {"rank": 14, "form": 74, "worldCup": 70, "continental": 72, "note": "Host, frequent knockout qualifier"},
    "South Africa": {"rank": 60, "form": 55, "worldCup": 38, "continental": 58, "note": "CAF qualifier, limited World Cup record"},
    "South Korea": {"rank": 25, "form": 68, "worldCup": 65, "continental": 66, "note": "Regular World Cup side"},
    "Czech Republic": {"rank": 40, "form": 61, "worldCup": 58, "continental": 62, "note": "Strong historical record"},
    "Canada": {"rank": 30, "form": 64, "worldCup": 36, "continental": 66, "note": "Host, improving CONCACAF side"},
    "Bosnia and Herzegovina": {"rank": 64, "form": 52, "worldCup": 35, "continental": 49, "note": "Second World Cup appearance"},
    "Qatar": {"rank": 56, "form": 58, "worldCup": 34, "continental": 68, "note": "Recent Asian champion pedigree"},
    "Switzerland": {"rank": 19, "form": 70, "worldCup": 68, "continental": 65, "note": "Consistent knockout contender"},
    "Brazil": {"rank": 6, "form": 78, "worldCup": 98, "continental": 82, "note": "Five-time champion"},
    "Morocco": {"rank": 7, "form": 82, "worldCup": 78, "continental": 80, "note": "2022 semifinalist"},
    "Haiti": {"rank": 83, "form": 46, "worldCup": 26, "continental": 45, "note": "Returning after long absence"},
    "Scotland": {"rank": 42, "form": 58, "worldCup": 48, "continental": 55, "note": "Experienced but limited knockout history"},
    "United States": {"rank": 17, "form": 70, "worldCup": 63, "continental": 75, "note": "Host with solid CONCACAF record"},
    "Paraguay": {"rank": 41, "form": 60, "worldCup": 57, "continental": 61, "note": "CONMEBOL defensive profile"},
    "Australia": {"rank": 27, "form": 67, "worldCup": 60, "continental": 65, "note": "Recent round of 16 side"},
    "Turkey": {"rank": 22, "form": 72, "worldCup": 64, "continental": 70, "note": "High-upside UEFA qualifier"},
    "Germany": {"rank": 9, "form": 76, "worldCup": 96, "continental": 78, "note": "Four-time champion"},
    "Curacao": {"rank": 82, "form": 48, "worldCup": 20, "continental": 48, "note": "World Cup debutant"},
    "Ivory Coast": {"rank": 42, "form": 65, "worldCup": 45, "continental": 82, "note": "Recent AFCON winner profile"},
    "Ecuador": {"rank": 23, "form": 71, "worldCup": 57, "continental": 66, "note": "Strong CONMEBOL qualification"},
    "Netherlands": {"rank": 8, "form": 77, "worldCup": 88, "continental": 78, "note": "Three-time runner-up"},
    "Japan": {"rank": 18, "form": 73, "worldCup": 64, "continental": 74, "note": "Consistent AFC power"},
    "Sweden": {"rank": 38, "form": 62, "worldCup": 70, "continental": 61, "note": "Historical World Cup pedigree"},
    "Tunisia": {"rank": 45, "form": 59, "worldCup": 43, "continental": 62, "note": "Experienced CAF qualifier"},
    "Belgium": {"rank": 9, "form": 74, "worldCup": 78, "continental": 72, "note": "Recent third-place World Cup finish"},
    "Egypt": {"rank": 29, "form": 69, "worldCup": 42, "continental": 78, "note": "Strong African tournament history"},
    "Iran": {"rank": 20, "form": 68, "worldCup": 50, "continental": 67, "note": "Consistent AFC qualifier"},
    "New Zealand": {"rank": 85, "form": 50, "worldCup": 36, "continental": 58, "note": "OFC winner"},
    "Spain": {"rank": 2, "form": 84, "worldCup": 88, "continental": 90, "note": "European champion, 2010 World Cup winner"},
    "Cape Verde": {"rank": 67, "form": 57, "worldCup": 20, "continental": 60, "note": "World Cup debutant"},
    "Saudi Arabia": {"rank": 61, "form": 56, "worldCup": 48, "continental": 62, "note": "Experienced AFC side"},
    "Uruguay": {"rank": 16, "form": 72, "worldCup": 86, "continental": 80, "note": "Two-time champion"},
    "France": {"rank": 3, "form": 84, "worldCup": 94, "continental": 86, "note": "Recent finalist and two-time champion"},
    "Senegal": {"rank": 15, "form": 75, "worldCup": 66, "continental": 78, "note": "CAF elite profile"},
    "Iraq": {"rank": 57, "form": 58, "worldCup": 30, "continental": 63, "note": "AFC playoff qualifier"},
    "Norway": {"rank": 31, "form": 69, "worldCup": 47, "continental": 61, "note": "Returning UEFA qualifier"},
    "Argentina": {"rank": 2, "form": 84, "worldCup": 96, "continental": 88, "note": "Defending champion"},
    "Algeria": {"rank": 35, "form": 66, "worldCup": 55, "continental": 76, "note": "AFCON pedigree"},
    "Austria": {"rank": 24, "form": 71, "worldCup": 62, "continental": 68, "note": "Strong UEFA form"},
    "Jordan": {"rank": 66, "form": 61, "worldCup": 20, "continental": 66, "note": "World Cup debutant, Asian Cup finalist profile"},
    "Portugal": {"rank": 5, "form": 81, "worldCup": 78, "continental": 86, "note": "UEFA contender"},
    "DR Congo": {"rank": 46, "form": 62, "worldCup": 32, "continental": 67, "note": "CAF playoff qualifier"},
    "Uzbekistan": {"rank": 50, "form": 63, "worldCup": 20, "continental": 62, "note": "World Cup debutant"},
    "Colombia": {"rank": 13, "form": 76, "worldCup": 70, "continental": 79, "note": "CONMEBOL contender"},
    "England": {"rank": 4, "form": 82, "worldCup": 84, "continental": 85, "note": "Recent Euro finalist profile"},
    "Croatia": {"rank": 11, "form": 74, "worldCup": 86, "continental": 75, "note": "Recent finalist and semifinalist"},
    "Ghana": {"rank": 73, "form": 54, "worldCup": 58, "continental": 65, "note": "2010 quarterfinalist"},
    "Panama": {"rank": 34, "form": 63, "worldCup": 32, "continental": 61, "note": "CONCACAF qualifier"},
}

ALIASES = {
    "korea republic": "South Korea",
    "south korea": "South Korea",
    "czechia": "Czech Republic",
    "czech republic": "Czech Republic",
    "usa": "United States",
    "united states": "United States",
    "turkiye": "Turkey",
    "türkiye": "Turkey",
    "curaçao": "Curacao",
    "curacao": "Curacao",
    "côte d'ivoire": "Ivory Coast",
    "cote d'ivoire": "Ivory Coast",
    "ivory coast": "Ivory Coast",
    "ir iran": "Iran",
    "iran": "Iran",
    "congo dr": "DR Congo",
    "dr congo": "DR Congo",
    "cabo verde": "Cape Verde",
    "cape verde": "Cape Verde",
}

MODEL = {
    "weights": {"rank": 0.42, "form": 0.22, "worldCup": 0.20, "continental": 0.16},
    "hostTeams": ["Mexico", "Canada", "United States"],
    "hostAdvantage": 3.5,
    "knockoutMultiplier": 1.08,
    "liveGoalDiffWeight": 1.8,
    "liveWinBonus": 2.5,
    "liveAdjustmentCap": 10,
    "adaptive": {
        "enabled": True,
        "surpriseRate": 1.25,
        "cap": 8,
        "description": "Uses actual minus predicted goal-margin residuals from completed group matches to adjust future team strength.",
    },
    "simulation": {
        "runs": 10000,
        "seed": 20260619,
        "description": "Monte Carlo champion probabilities use Poisson goal sampling and current official results.",
    },
    "historicalCalibration": {
        "enabled": True,
        "defaultLimit": 10000,
        "defaultTeamMatchesPerTeam": 60,
        "from": "2022-01-01T00:00:00Z",
        "to": "2026-06-19T23:59:59Z",
        "chunkSize": 500,
        "cap": 6,
        "halfLifeDays": 365,
        "baselinePpg": 1.35,
        "baselineGoalsFor": 1.25,
        "baselineGoalsAgainst": 1.15,
        "pointsWeight": 4.0,
        "goalDifferenceWeight": 3.0,
        "scoringWeight": 0.9,
        "defenseWeight": 0.9,
        "opponentAdjustedMarginWeight": 1.5,
        "description": "Uses recency-weighted completed historical FIFA calendar matches involving tournament teams to adjust base strength.",
    },
}

R32 = [
    {"id": 73, "a": {"type": "rank", "group": "A", "rank": 2}, "b": {"type": "rank", "group": "B", "rank": 2}},
    {"id": 74, "a": {"type": "rank", "group": "E", "rank": 1}, "b": {"type": "third", "groups": ["A", "B", "C", "D", "F"]}},
    {"id": 75, "a": {"type": "rank", "group": "F", "rank": 1}, "b": {"type": "rank", "group": "C", "rank": 2}},
    {"id": 76, "a": {"type": "rank", "group": "C", "rank": 1}, "b": {"type": "rank", "group": "F", "rank": 2}},
    {"id": 77, "a": {"type": "rank", "group": "I", "rank": 1}, "b": {"type": "third", "groups": ["C", "D", "F", "G", "H"]}},
    {"id": 78, "a": {"type": "rank", "group": "E", "rank": 2}, "b": {"type": "rank", "group": "I", "rank": 2}},
    {"id": 79, "a": {"type": "rank", "group": "A", "rank": 1}, "b": {"type": "third", "groups": ["C", "E", "F", "H", "I"]}},
    {"id": 80, "a": {"type": "rank", "group": "L", "rank": 1}, "b": {"type": "third", "groups": ["E", "H", "I", "J", "K"]}},
    {"id": 81, "a": {"type": "rank", "group": "D", "rank": 1}, "b": {"type": "third", "groups": ["B", "E", "F", "I", "J"]}},
    {"id": 82, "a": {"type": "rank", "group": "G", "rank": 1}, "b": {"type": "third", "groups": ["A", "E", "H", "I", "J"]}},
    {"id": 83, "a": {"type": "rank", "group": "K", "rank": 2}, "b": {"type": "rank", "group": "L", "rank": 2}},
    {"id": 84, "a": {"type": "rank", "group": "H", "rank": 1}, "b": {"type": "rank", "group": "J", "rank": 2}},
    {"id": 85, "a": {"type": "rank", "group": "B", "rank": 1}, "b": {"type": "third", "groups": ["E", "F", "G", "I", "J"]}},
    {"id": 86, "a": {"type": "rank", "group": "J", "rank": 1}, "b": {"type": "rank", "group": "H", "rank": 2}},
    {"id": 87, "a": {"type": "rank", "group": "K", "rank": 1}, "b": {"type": "third", "groups": ["D", "E", "I", "J", "L"]}},
    {"id": 88, "a": {"type": "rank", "group": "D", "rank": 2}, "b": {"type": "rank", "group": "G", "rank": 2}},
]

NEXT_ROUNDS = {
    "r16": [
        {"id": 89, "a": {"type": "winner", "match": 74}, "b": {"type": "winner", "match": 77}},
        {"id": 90, "a": {"type": "winner", "match": 73}, "b": {"type": "winner", "match": 75}},
        {"id": 91, "a": {"type": "winner", "match": 76}, "b": {"type": "winner", "match": 78}},
        {"id": 92, "a": {"type": "winner", "match": 79}, "b": {"type": "winner", "match": 80}},
        {"id": 93, "a": {"type": "winner", "match": 83}, "b": {"type": "winner", "match": 84}},
        {"id": 94, "a": {"type": "winner", "match": 81}, "b": {"type": "winner", "match": 82}},
        {"id": 95, "a": {"type": "winner", "match": 86}, "b": {"type": "winner", "match": 88}},
        {"id": 96, "a": {"type": "winner", "match": 85}, "b": {"type": "winner", "match": 87}},
    ],
    "qf": [
        {"id": 97, "a": {"type": "winner", "match": 89}, "b": {"type": "winner", "match": 90}},
        {"id": 98, "a": {"type": "winner", "match": 93}, "b": {"type": "winner", "match": 94}},
        {"id": 99, "a": {"type": "winner", "match": 91}, "b": {"type": "winner", "match": 92}},
        {"id": 100, "a": {"type": "winner", "match": 95}, "b": {"type": "winner", "match": 96}},
    ],
    "sf": [
        {"id": 101, "a": {"type": "winner", "match": 97}, "b": {"type": "winner", "match": 98}},
        {"id": 102, "a": {"type": "winner", "match": 99}, "b": {"type": "winner", "match": 100}},
    ],
    "third": [{"id": 103, "a": {"type": "loser", "match": 101}, "b": {"type": "loser", "match": 102}}],
    "final": [{"id": 104, "a": {"type": "winner", "match": 101}, "b": {"type": "winner", "match": 102}}],
}


def canonical(name):
    return ALIASES.get(str(name or "").strip().lower(), name)


def localized_name(value):
    if not value:
        return ""
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        english = next((item for item in value if item.get("Locale") in {"en-GB", "en"}), None)
        return (english or value[0]).get("Description", "")
    return ""


def team_name(side):
    if not side:
        return ""
    return localized_name(side.get("TeamName") or side.get("Name")) or side.get("ShortClubName", "")


def build_group_matches():
    matches = []
    match_index = 1
    for group, teams in GROUPS.items():
        for index, (home_index, away_index, matchday) in enumerate(GROUP_PAIRINGS, start=1):
            matches.append(
                {
                    "id": f"{group}-{index}",
                    "group": group,
                    "matchday": matchday,
                    "home": teams[home_index],
                    "away": teams[away_index],
                    "defaultMatchNumber": match_index,
                }
            )
            match_index += 1
    return matches


def fetch_json(url):
    request = urllib.request.Request(url, headers={"User-Agent": "WorldCupForecast/1.0"})
    with urllib.request.urlopen(request, timeout=25) as response:
        return json.loads(response.read().decode("utf-8"))


def fetch_historical_matches(limit):
    if limit <= 0:
        return []

    config = MODEL["historicalCalibration"]
    collected = []
    seen_hashes = set()
    continuation_hash = None
    continuation_token = None

    while len(collected) < limit:
        count = min(config["chunkSize"], limit - len(collected))
        params = (
            f"language=en&count={count}"
            f"&from={config['from']}"
            f"&to={config['to']}"
        )
        if continuation_hash:
            params += f"&continuationhash={continuation_hash}"
        request = urllib.request.Request(
            f"{HISTORICAL_MATCHES_URL}?{params}",
            headers={"User-Agent": "WorldCupForecast/1.0"},
        )
        if continuation_token:
            request.add_header("x-mdp-continuation-token", continuation_token)
        with urllib.request.urlopen(request, timeout=30) as response:
            payload = json.loads(response.read().decode("utf-8"))

        results = payload.get("Results", [])
        if not results:
            break
        collected.extend(results)
        continuation_hash = payload.get("ContinuationHash")
        continuation_token = payload.get("ContinuationToken")
        if not continuation_hash or continuation_hash in seen_hashes:
            break
        seen_hashes.add(continuation_hash)

    return collected[:limit]


def fetch_team_history(team_ids, per_team_limit):
    if per_team_limit <= 0:
        return []

    config = MODEL["historicalCalibration"]
    matches = []
    for team, team_id in sorted(team_ids.items()):
        params = (
            f"language=en&count={per_team_limit}"
            f"&idTeam={team_id}"
            f"&from={config['from']}"
            f"&to={config['to']}"
        )
        request = urllib.request.Request(
            f"{HISTORICAL_MATCHES_URL}?{params}",
            headers={"User-Agent": "WorldCupForecast/1.0"},
        )
        with urllib.request.urlopen(request, timeout=30) as response:
            payload = json.loads(response.read().decode("utf-8"))
        matches.extend(payload.get("Results", []))
    return matches


def dedupe_matches(matches):
    deduped = {}
    for index, match in enumerate(matches):
        key = match.get("IdMatch") or f"{match.get('Date')}|{team_name(match.get('Home'))}|{team_name(match.get('Away'))}|{index}"
        deduped[key] = match
    return list(deduped.values())


def first_number(*values):
    for value in values:
        if isinstance(value, int):
            return value
        if isinstance(value, float) and math.isfinite(value):
            return int(value)
    return None


def score_from_match(match):
    home = first_number(match.get("HomeTeamScore"), (match.get("Home") or {}).get("Score"))
    away = first_number(match.get("AwayTeamScore"), (match.get("Away") or {}).get("Score"))
    if home is None or away is None:
        return None
    score = {"home": home, "away": away}
    winner = winner_from_match(match)
    if winner:
        score["winner"] = winner
    return score


def completed_score_from_match(match):
    score = score_from_match(match)
    if not score:
        return None
    if match.get("MatchStatus") not in {0, 10, None}:
        return None
    return score


def winner_from_match(match):
    winner_id = match.get("Winner")
    if not winner_id:
        return None
    home = match.get("Home") or {}
    away = match.get("Away") or {}
    if winner_id == home.get("IdTeam"):
        return canonical(team_name(home))
    if winner_id == away.get("IdTeam"):
        return canonical(team_name(away))
    return None


def parse_official_matches(matches, group_matches):
    official_scores = {"group": {}, "knockout": {}}
    match_numbers = {}
    pair_to_group_match = {}
    for match in group_matches:
        home = canonical(match["home"])
        away = canonical(match["away"])
        pair_to_group_match[(home, away)] = (match, False)
        pair_to_group_match[(away, home)] = (match, True)

    for match in matches:
        match_number = match.get("MatchNumber")
        score = score_from_match(match)
        home = canonical(team_name(match.get("Home")))
        away = canonical(team_name(match.get("Away")))
        official_id = match.get("IdMatch")
        if isinstance(match_number, int) and 73 <= match_number <= 104:
            if score:
                official_scores["knockout"][str(match_number)] = score
            continue

        match_info = pair_to_group_match.get((home, away))
        if not match_info:
            continue
        app_match, reversed_order = match_info
        match_numbers[app_match["id"]] = {"number": match_number, "id": official_id}
        if score:
            official_scores["group"][app_match["id"]] = (
                {"home": score["away"], "away": score["home"]} if reversed_order else score
            )

    return official_scores, match_numbers


def team_ids_from_matches(matches):
    team_ids = {}
    for match in matches:
        for side_name in ("Home", "Away"):
            side = match.get(side_name) or {}
            team = canonical(team_name(side))
            team_id = side.get("IdTeam")
            if team in TEAM_DATA and team_id:
                team_ids[team] = team_id
    return team_ids


def strength(team):
    data = TEAM_DATA[team]
    rank_score = max(12, min(100, 104 - data["rank"]))
    weights = MODEL["weights"]
    return (
        rank_score * weights["rank"]
        + data["form"] * weights["form"]
        + data["worldCup"] * weights["worldCup"]
        + data["continental"] * weights["continental"]
    )


def parse_datetime(value):
    if not isinstance(value, str) or not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def match_datetime(match):
    return parse_datetime(match.get("Date")) or parse_datetime(match.get("LocalDate"))


def recency_weight(match, reference_date):
    match_date = match_datetime(match)
    if not match_date:
        return 1.0
    age_days = max(0.0, (reference_date - match_date).total_seconds() / 86400)
    half_life = MODEL["historicalCalibration"]["halfLifeDays"]
    return 0.5 ** (age_days / half_life)


def result_points(goals_for, goals_against):
    if goals_for > goals_against:
        return 3
    if goals_for == goals_against:
        return 1
    return 0


def empty_historical_stats():
    return {
        "matches": 0,
        "wins": 0,
        "draws": 0,
        "losses": 0,
        "points": 0,
        "gf": 0,
        "ga": 0,
        "gd": 0,
        "weightedMatches": 0.0,
        "weightedPoints": 0.0,
        "weightedGf": 0.0,
        "weightedGa": 0.0,
        "weightedGd": 0.0,
        "weightedOpponentAdjustedGd": 0.0,
    }


def add_historical_team_result(stats, team, opponent, goals_for, goals_against, weight):
    points = result_points(goals_for, goals_against)
    goal_diff = goals_for - goals_against
    expected_margin = (strength(team) - strength(opponent)) / 35
    opponent_adjusted_margin = clamp(goal_diff - expected_margin, -5, 5)
    stats["matches"] += 1
    stats["wins"] += 1 if goals_for > goals_against else 0
    stats["draws"] += 1 if goals_for == goals_against else 0
    stats["losses"] += 1 if goals_for < goals_against else 0
    stats["points"] += points
    stats["gf"] += goals_for
    stats["ga"] += goals_against
    stats["gd"] += goal_diff
    stats["weightedMatches"] += weight
    stats["weightedPoints"] += points * weight
    stats["weightedGf"] += goals_for * weight
    stats["weightedGa"] += goals_against * weight
    stats["weightedGd"] += goal_diff * weight
    stats["weightedOpponentAdjustedGd"] += opponent_adjusted_margin * weight


def historical_calibration(matches):
    teams = set(TEAM_DATA)
    config = MODEL["historicalCalibration"]
    reference_date = parse_datetime(config["to"]) or datetime.now(timezone.utc)
    stats = {team: empty_historical_stats() for team in teams}
    used_matches = 0
    total_weight = 0.0
    oldest_match = None
    newest_match = None

    for match in matches:
        home = canonical(team_name(match.get("Home")))
        away = canonical(team_name(match.get("Away")))
        if home not in teams or away not in teams:
            continue
        score = completed_score_from_match(match)
        if not score:
            continue

        weight = recency_weight(match, reference_date)
        add_historical_team_result(stats[home], home, away, score["home"], score["away"], weight)
        add_historical_team_result(stats[away], away, home, score["away"], score["home"], weight)
        used_matches += 1
        total_weight += weight
        played_at = match_datetime(match)
        if played_at and (oldest_match is None or played_at < oldest_match):
            oldest_match = played_at
        if played_at and (newest_match is None or played_at > newest_match):
            newest_match = played_at

    cap = config["cap"]
    adjustments = {}
    table = {}
    for team, row in stats.items():
        weighted_matches = row["weightedMatches"]
        if not row["matches"] or not weighted_matches:
            adjustments[team] = 0
            table[team] = {**row, "ppg": 0, "gdPerMatch": 0, "weightedPpg": 0, "weightedGdPerMatch": 0, "adjustment": 0}
            continue
        ppg = row["points"] / row["matches"]
        gd_per_match = row["gd"] / row["matches"]
        weighted_ppg = row["weightedPoints"] / weighted_matches
        weighted_gf_per_match = row["weightedGf"] / weighted_matches
        weighted_ga_per_match = row["weightedGa"] / weighted_matches
        weighted_gd_per_match = row["weightedGd"] / weighted_matches
        opponent_adjusted_gd = row["weightedOpponentAdjustedGd"] / weighted_matches
        adjustment = clamp(
            ((weighted_ppg - config["baselinePpg"]) * config["pointsWeight"])
            + (weighted_gd_per_match * config["goalDifferenceWeight"])
            + ((weighted_gf_per_match - config["baselineGoalsFor"]) * config["scoringWeight"])
            - ((weighted_ga_per_match - config["baselineGoalsAgainst"]) * config["defenseWeight"])
            + (opponent_adjusted_gd * config["opponentAdjustedMarginWeight"]),
            -cap,
            cap,
        )
        adjustments[team] = round(adjustment, 3)
        table[team] = {
            **row,
            "ppg": round(ppg, 3),
            "gdPerMatch": round(gd_per_match, 3),
            "weightedMatches": round(weighted_matches, 3),
            "weightedPpg": round(weighted_ppg, 3),
            "weightedGfPerMatch": round(weighted_gf_per_match, 3),
            "weightedGaPerMatch": round(weighted_ga_per_match, 3),
            "weightedGdPerMatch": round(weighted_gd_per_match, 3),
            "opponentAdjustedGdPerMatch": round(opponent_adjusted_gd, 3),
            "adjustment": round(adjustment, 3),
        }

    return {
        "sourceMatchesFetched": len(matches),
        "usedMatches": used_matches,
        "effectiveMatchWeight": round(total_weight, 3),
        "oldestMatchDate": oldest_match.isoformat() if oldest_match else None,
        "newestMatchDate": newest_match.isoformat() if newest_match else None,
        "adjustments": adjustments,
        "teamStats": table,
    }


def score_from_strength_diff(diff, stage="group"):
    if stage != "group":
        diff *= MODEL["knockoutMultiplier"]

    absolute = abs(diff)
    if absolute < 5:
        favorite, underdog = (1, 1) if stage == "group" else (2, 1)
    elif absolute < 13:
        favorite, underdog = 2, 1
    elif absolute < 25:
        favorite, underdog = 2, 0
    else:
        favorite, underdog = 3, 0 if absolute > 36 else 1
    return {"home": favorite, "away": underdog} if diff >= 0 else {"home": underdog, "away": favorite}


def predict_score_from_strengths(home, away, strengths, stage="group"):
    diff = strengths[home] - strengths[away]
    if home in MODEL["hostTeams"]:
        diff += MODEL["hostAdvantage"]
    if away in MODEL["hostTeams"]:
        diff -= MODEL["hostAdvantage"]
    return score_from_strength_diff(diff, stage)


def predict_score(home, away, stage="group"):
    return predict_score_from_strengths(home, away, {team: strength(team) for team in TEAM_DATA}, stage)


def clamp(value, minimum, maximum):
    return min(maximum, max(minimum, value))


def base_strengths(historical_adjustments=None):
    historical_adjustments = historical_adjustments or {}
    return {team: strength(team) + historical_adjustments.get(team, 0.0) for team in TEAM_DATA}


def baseline_group_predictions(group_matches, historical_adjustments=None):
    strengths = base_strengths(historical_adjustments)
    return {
        match["id"]: predict_score_from_strengths(match["home"], match["away"], strengths, "group")
        for match in group_matches
    }


def strength_adjustments(official_group_scores, group_matches, historical_adjustments=None):
    adjustments = {team: 0.0 for teams in GROUPS.values() for team in teams}
    baselines = baseline_group_predictions(group_matches, historical_adjustments)
    adaptive = MODEL["adaptive"]
    for match in group_matches:
        actual = official_group_scores.get(match["id"])
        predicted = baselines.get(match["id"])
        if not actual or not predicted:
            continue

        home_diff = actual["home"] - actual["away"]
        away_diff = -home_diff
        adjustments[match["home"]] += home_diff * MODEL["liveGoalDiffWeight"]
        adjustments[match["away"]] += away_diff * MODEL["liveGoalDiffWeight"]
        if home_diff > 0:
            adjustments[match["home"]] += MODEL["liveWinBonus"]
            adjustments[match["away"]] -= MODEL["liveWinBonus"]
        elif home_diff < 0:
            adjustments[match["home"]] -= MODEL["liveWinBonus"]
            adjustments[match["away"]] += MODEL["liveWinBonus"]

        surprise = home_diff - (predicted["home"] - predicted["away"])
        adjustments[match["home"]] += clamp(surprise * adaptive["surpriseRate"], -adaptive["cap"], adaptive["cap"])
        adjustments[match["away"]] -= clamp(surprise * adaptive["surpriseRate"], -adaptive["cap"], adaptive["cap"])

    return {
        team: clamp(value, -MODEL["liveAdjustmentCap"] - adaptive["cap"], MODEL["liveAdjustmentCap"] + adaptive["cap"])
        for team, value in adjustments.items()
    }


def adjusted_strengths(official_group_scores, group_matches, historical_adjustments=None):
    historical_adjustments = historical_adjustments or {}
    adjustments = strength_adjustments(official_group_scores, group_matches, historical_adjustments)
    return {
        team: strength(team) + adjustments.get(team, 0.0) + historical_adjustments.get(team, 0.0)
        for teams in GROUPS.values()
        for team in teams
    }


def poisson_sample(rng, rate):
    threshold = math.exp(-rate)
    product = 1.0
    count = 0
    while product > threshold:
        count += 1
        product *= rng.random()
    return count - 1


def sample_score(home, away, stage, strengths, rng):
    diff = strengths[home] - strengths[away]
    if home in MODEL["hostTeams"]:
        diff += MODEL["hostAdvantage"]
    if away in MODEL["hostTeams"]:
        diff -= MODEL["hostAdvantage"]
    if stage != "group":
        diff *= MODEL["knockoutMultiplier"]

    home_rate = clamp(1.25 + diff / 42, 0.25, 3.4)
    away_rate = clamp(1.05 - diff / 42, 0.25, 3.2)
    score = {"home": poisson_sample(rng, home_rate), "away": poisson_sample(rng, away_rate)}
    if stage != "group" and score["home"] == score["away"]:
        home_probability = 1 / (1 + math.exp(-diff / 12))
        score["winner"] = home if rng.random() < home_probability else away
    return score


def sort_rows(rows):
    return sorted(rows, key=lambda row: (-row["pts"], -row["gd"], -row["gf"], row["seed"]))


def calculate_table_from_scores(group, group_scores):
    rows = {
        team: {"team": team, "group": group, "seed": index + 1, "pld": 0, "w": 0, "d": 0, "l": 0, "gf": 0, "ga": 0, "gd": 0, "pts": 0}
        for index, team in enumerate(GROUPS[group])
    }
    for match in (item for item in build_group_matches() if item["group"] == group):
        score = group_scores[match["id"]]
        home = rows[match["home"]]
        away = rows[match["away"]]
        home["pld"] += 1
        away["pld"] += 1
        home["gf"] += score["home"]
        home["ga"] += score["away"]
        away["gf"] += score["away"]
        away["ga"] += score["home"]
        if score["home"] > score["away"]:
            home["w"] += 1
            away["l"] += 1
            home["pts"] += 3
        elif score["home"] < score["away"]:
            away["w"] += 1
            home["l"] += 1
            away["pts"] += 3
        else:
            home["d"] += 1
            away["d"] += 1
            home["pts"] += 1
            away["pts"] += 1
    for row in rows.values():
        row["gd"] = row["gf"] - row["ga"]
    return sort_rows(rows.values())


def assign_third_slots(qualified_thirds):
    groups = [row["group"] for row in qualified_thirds]
    slots = [
        {"matchId": match["id"], "candidates": [group for group in match["b"]["groups"] if group in groups]}
        for match in R32
        if match["b"]["type"] == "third"
    ]
    slots.sort(key=lambda slot: (len(slot["candidates"]), slot["matchId"]))
    ranking_index = {row["group"]: index for index, row in enumerate(qualified_thirds)}

    def search(slot_index, used, assignment):
        if slot_index == len(slots):
            return assignment
        slot = slots[slot_index]
        candidates = sorted(
            [group for group in slot["candidates"] if group not in used],
            key=lambda group: ranking_index[group],
        )
        for group in candidates:
            result = search(slot_index + 1, used | {group}, {**assignment, slot["matchId"]: group})
            if result:
                return result
        return None

    return search(0, set(), {}) or {}


def resolve_slot(slot, tables, third_assignments, results, match_id):
    if slot["type"] == "rank":
        return tables[slot["group"]][slot["rank"] - 1]["team"]
    if slot["type"] == "third":
        group = third_assignments.get(match_id)
        return tables[group][2]["team"] if group else None
    if slot["type"] == "winner":
        return results.get(slot["match"], {}).get("winner")
    if slot["type"] == "loser":
        return results.get(slot["match"], {}).get("loser")
    return None


def simulate_once(official_scores, group_matches, strengths, rng):
    group_scores = {}
    for match in group_matches:
        group_scores[match["id"]] = official_scores["group"].get(match["id"]) or sample_score(match["home"], match["away"], "group", strengths, rng)

    tables = {group: calculate_table_from_scores(group, group_scores) for group in GROUPS}
    third_rankings = sort_rows([{**tables[group][2], "place": 3} for group in GROUPS])[:8]
    third_assignments = assign_third_slots(third_rankings)
    results = {}

    def play(match):
        home = resolve_slot(match["a"], tables, third_assignments, results, match["id"])
        away = resolve_slot(match["b"], tables, third_assignments, results, match["id"])
        score = official_scores["knockout"].get(str(match["id"])) or sample_score(home, away, "knockout", strengths, rng)
        if score["home"] > score["away"]:
            winner = home
        elif score["away"] > score["home"]:
            winner = away
        else:
            winner = score.get("winner") or (home if strengths[home] >= strengths[away] else away)
        results[match["id"]] = {"winner": winner, "loser": away if winner == home else home}

    for match in R32:
        play(match)
    for round_matches in NEXT_ROUNDS.values():
        for match in round_matches:
            play(match)
    return results[104]["winner"]


def monte_carlo(official_scores, group_matches, calibration):
    config = MODEL["simulation"]
    rng = random.Random(config["seed"])
    strengths = adjusted_strengths(official_scores["group"], group_matches, calibration.get("adjustments", {}))
    champions = Counter(simulate_once(official_scores, group_matches, strengths, rng) for _ in range(config["runs"]))
    return {
        "runs": config["runs"],
        "seed": config["seed"],
        "championProbabilities": [
            {"team": team, "probability": round(count / config["runs"], 4), "wins": count}
            for team, count in champions.most_common()
        ],
    }


def build_model_data(fetch_official=True, official_payload=None, history_payload=None, history_limit=0, team_history_per_team=0):
    group_matches = build_group_matches()
    official_scores = {"group": {}, "knockout": {}}
    official_error = None
    official_match_count = 0
    official_numbers = {}
    official_matches = []

    if official_payload:
        official_matches = official_payload.get("Results", [])
        official_match_count = len(official_matches)
        official_scores, official_numbers = parse_official_matches(official_matches, group_matches)
    elif fetch_official:
        try:
            payload = fetch_json(OFFICIAL_MATCHES_URL)
            official_matches = payload.get("Results", [])
            official_match_count = len(official_matches)
            official_scores, official_numbers = parse_official_matches(official_matches, group_matches)
        except Exception as exc:
            official_error = str(exc)

    historical_error = None
    historical_matches = []
    broad_history_count = 0
    team_history_count = 0
    if history_payload:
        historical_matches = history_payload.get("Results", history_payload if isinstance(history_payload, list) else [])
    elif history_limit > 0:
        try:
            historical_matches = fetch_historical_matches(history_limit)
            broad_history_count = len(historical_matches)
        except Exception as exc:
            historical_error = str(exc)
    if team_history_per_team > 0:
        try:
            team_history = fetch_team_history(team_ids_from_matches(official_matches), team_history_per_team)
            team_history_count = len(team_history)
            historical_matches = dedupe_matches([*historical_matches, *team_history])
        except Exception as exc:
            historical_error = str(exc) if not historical_error else f"{historical_error}; {exc}"
    calibration = historical_calibration(historical_matches)
    calibration["error"] = historical_error
    calibration["broadMatchesFetched"] = broad_history_count
    calibration["teamMatchesFetched"] = team_history_count
    calibration["teamIdsFound"] = len(team_ids_from_matches(official_matches))

    for match in group_matches:
        meta = official_numbers.get(match["id"])
        if meta:
            match["officialMatchNumber"] = meta["number"]
            match["officialId"] = meta["id"]
        else:
            match["officialMatchNumber"] = match["defaultMatchNumber"]

    baselines = baseline_group_predictions(group_matches, calibration.get("adjustments", {}))
    return {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "source": "worldcup_model.py",
        "officialApi": {
            "base": "https://api.fifa.com/api/v3",
            "matchesUrl": OFFICIAL_MATCHES_URL,
            "competitionId": "17",
            "seasonId": "285023",
            "officialMatchCount": official_match_count,
            "error": official_error,
        },
        "groups": GROUPS,
        "groupMatches": group_matches,
        "r32": R32,
        "nextRounds": NEXT_ROUNDS,
        "teamData": TEAM_DATA,
        "aliases": ALIASES,
        "model": MODEL,
        "historicalCalibration": calibration,
        "officialScores": official_scores,
        "baselineGroupPredictions": baselines,
        "monteCarlo": monte_carlo(official_scores, group_matches, calibration),
    }


def write_js(data, path):
    path.write_text(
        "window.WORLD_CUP_MODEL_DATA = "
        + json.dumps(data, indent=2, sort_keys=True)
        + ";\n",
        encoding="utf-8",
    )


def main():
    parser = argparse.ArgumentParser(description="Build World Cup 2026 model data for the frontend.")
    parser.add_argument("--refresh", action="store_true", help="Fetch official FIFA scores and regenerate worldcup_model_data.js.")
    parser.add_argument("--no-fetch", action="store_true", help="Generate model data without calling FIFA.")
    parser.add_argument("--official-json", default=None, help="Read a previously downloaded FIFA matches JSON file instead of calling the network.")
    parser.add_argument("--history-json", default=None, help="Read a local historical FIFA matches JSON file for calibration.")
    parser.add_argument("--history-limit", type=int, default=0, help="Fetch up to this many historical FIFA calendar matches for calibration.")
    parser.add_argument("--team-history-per-team", type=int, default=0, help="Fetch this many FIFA calendar matches for each World Cup team ID.")
    parser.add_argument("--output", default=None, help="Output JS data file path.")
    args = parser.parse_args()

    script_dir = Path(__file__).resolve().parent
    output = Path(args.output).resolve() if args.output else script_dir / "worldcup_model_data.js"
    official_payload = None
    if args.official_json:
        official_payload = json.loads(Path(args.official_json).read_text(encoding="utf-8"))
    history_payload = None
    if args.history_json:
        history_payload = json.loads(Path(args.history_json).read_text(encoding="utf-8"))
    data = build_model_data(
        fetch_official=not args.no_fetch,
        official_payload=official_payload,
        history_payload=history_payload,
        history_limit=args.history_limit,
        team_history_per_team=args.team_history_per_team,
    )
    write_js(data, output)

    official_total = len(data["officialScores"]["group"]) + len(data["officialScores"]["knockout"])
    print(f"Wrote {output}")
    print(f"Official matches seen: {data['officialApi']['officialMatchCount']}")
    print(f"Official scores applied to app data: {official_total}")
    print(f"Historical matches fetched: {data['historicalCalibration']['sourceMatchesFetched']}")
    print(f"Historical matches used: {data['historicalCalibration']['usedMatches']}")
    if data["officialApi"]["error"]:
        print(f"Official fetch error: {data['officialApi']['error']}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
