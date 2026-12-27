//! Model grading, recommendations, and language advice computed in Rust.
//!
//! The frontend used to load the whole catalog JSON and run these formulas in
//! JavaScript on every render. Doing it in Rust keeps the catalog compiled in
//! the binary once, and leaves the webview with a small answer.

use std::collections::{HashMap, HashSet};

use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};

use super::{generated_description, language_identity, CatalogModel, CatalogRoot, ROOT};

const BENCHMARK_DICTATION_SECONDS: f64 = 30.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Grade {
    pub letter: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unsupported: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogCapabilities {
    pub streaming: bool,
    pub translate: bool,
    pub language_detection: bool,
    pub timestamps: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogModelInfo {
    pub id: String,
    pub name: String,
    pub description: String,
    pub repository: String,
    pub languages: Vec<String>,
    pub capabilities: CatalogCapabilities,
    pub quant: String,
    pub role: String,
    pub curated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogLanguageInfo {
    pub code: String,
    pub models: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanguageDetectorInfo {
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelAdvice {
    pub model_id: String,
    pub role: Option<String>,
    pub missing: Vec<String>,
    pub error: Option<f64>,
    pub wait: Option<f64>,
    pub grades: HashMap<String, Grade>,
    pub overall: Grade,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdviceRow {
    pub model_id: String,
    pub role: Option<String>,
    pub missing: Vec<String>,
    pub error: Option<f64>,
    pub wait: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdvicePick {
    pub model_id: String,
    pub role: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AdviceGroups {
    pub picks: Vec<AdviceRow>,
    pub others: Vec<AdviceRow>,
    pub partial: Vec<AdviceRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogAdvice {
    pub langs: Vec<String>,
    pub tier: String,
    pub picks: Vec<AdvicePick>,
    pub groups: AdviceGroups,
    pub models: HashMap<String, ModelAdvice>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogBootstrap {
    pub models: Vec<CatalogModelInfo>,
    pub languages: Vec<CatalogLanguageInfo>,
    pub weak_languages: Vec<String>,
    pub language_detector: Option<LanguageDetectorInfo>,
    pub advice: CatalogAdvice,
}

fn asr_models(root: &CatalogRoot) -> impl Iterator<Item = &CatalogModel> {
    root.models.iter().filter(|m| m.role == "asr")
}

fn curated_asr_models(root: &CatalogRoot) -> Vec<&CatalogModel> {
    root.models
        .iter()
        .filter(|m| m.role == "asr" && m.curated)
        .collect()
}

fn model_info(model: &CatalogModel) -> CatalogModelInfo {
    CatalogModelInfo {
        id: model.id.clone(),
        name: model.name.clone(),
        description: if model.description.is_empty() {
            generated_description(model)
        } else {
            model.description.clone()
        },
        repository: model.repository.clone(),
        languages: model.languages.clone(),
        capabilities: CatalogCapabilities {
            streaming: model.capabilities.streaming,
            translate: model.capabilities.translate,
            language_detection: model.capabilities.language_detection,
            timestamps: model.capabilities.timestamps,
        },
        quant: model.quant.clone(),
        role: model.role.clone(),
        curated: model.curated,
    }
}

/// A base code, without changing the identity or the model's exact code.
fn resolve_model_language<'a>(model: &'a CatalogModel, language: &str) -> Option<&'a str> {
    let wanted = language.trim().to_lowercase();
    if let Some(exact) = model
        .languages
        .iter()
        .find(|code| code.to_lowercase() == wanted)
    {
        return Some(exact.as_str());
    }
    let identity = language_identity(language);
    model
        .languages
        .iter()
        .find(|code| language_identity(code) == identity)
        .map(String::as_str)
}

fn model_matches_language(model: &CatalogModel, language: &str) -> bool {
    resolve_model_language(model, language).is_some()
}

fn unique_identities(languages: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for language in languages {
        let identity = language_identity(language);
        if seen.insert(identity.clone()) {
            out.push(identity);
        }
    }
    out
}

fn error_for_identity(model_id: &str, identity: &str) -> Option<f64> {
    ROOT.results
        .get(model_id)
        .and_then(|r| r.accuracy.get(identity))
        .map(|cell| cell.error)
}

fn geo_mean(values: &[f64]) -> f64 {
    let sum: f64 = values.iter().map(|v| v.ln()).sum();
    (sum / values.len() as f64).exp()
}

fn accuracy_grade(error: f64) -> Grade {
    let step = 2.0_f64.cbrt();
    let modifier_for = |ceiling: f64| -> &'static str {
        if error < ceiling / (step * step) {
            "+"
        } else if error < ceiling / step {
            ""
        } else {
            "-"
        }
    };
    let (letter, label) = if error >= 30.0 {
        ("F", "F".to_string())
    } else if error >= 20.0 {
        ("D", "D".to_string())
    } else if error < 5.0 {
        let m = modifier_for(5.0);
        ("A", format!("A{}", if m == "-" { "−" } else { m }))
    } else if error < 10.0 {
        let m = modifier_for(10.0);
        ("B", format!("B{}", if m == "-" { "−" } else { m }))
    } else {
        let m = modifier_for(20.0);
        ("C", format!("C{}", if m == "-" { "−" } else { m }))
    };
    Grade {
        letter: letter.to_string(),
        label,
        unsupported: None,
    }
}

fn grade_for(model: &CatalogModel, language: &str) -> Grade {
    if !model_matches_language(model, language) {
        return Grade {
            letter: "none".to_string(),
            label: "—".to_string(),
            unsupported: Some(true),
        };
    }
    let identity = language_identity(language);
    match error_for_identity(&model.id, &identity) {
        Some(error) => accuracy_grade(error),
        None => Grade {
            letter: "none".to_string(),
            label: "?".to_string(),
            unsupported: None,
        },
    }
}

fn average_error(model: &CatalogModel, langs: &[String]) -> Option<f64> {
    let mut errors = Vec::with_capacity(langs.len());
    for language in langs {
        let error = error_for_identity(&model.id, &language_identity(language))?;
        errors.push(error);
    }
    if errors.is_empty() {
        None
    } else {
        Some(geo_mean(&errors))
    }
}

fn overall_grade(model: &CatalogModel, langs: &[String]) -> Grade {
    if langs
        .iter()
        .any(|language| !model_matches_language(model, language))
    {
        return Grade {
            letter: "none".to_string(),
            label: "—".to_string(),
            unsupported: None,
        };
    }
    match average_error(model, langs) {
        Some(error) => accuracy_grade(error),
        None => Grade {
            letter: "none".to_string(),
            label: "?".to_string(),
            unsupported: None,
        },
    }
}

fn wait_seconds(model: &CatalogModel, tier: &str) -> Option<f64> {
    let perf = &ROOT.results.get(&model.id)?.performance;
    let xrt = if tier == "cpu" {
        perf.cpu
    } else {
        perf.accelerated
    }?;
    if xrt > 0.0 {
        Some(BENCHMARK_DICTATION_SECONDS / xrt)
    } else {
        None
    }
}

fn best_score(
    method: &super::Methodology,
    error: f64,
    worst: f64,
    wait: f64,
    streaming: bool,
) -> f64 {
    let weight = method.worst_language_weight;
    let blended = (1.0 - weight) * error + weight * worst;
    let accuracy = if streaming {
        blended * (1.0 - method.streaming_error_discount)
    } else {
        blended
    };
    let beta = (1.0 / (1.0 - method.speed_trade_error_share)).ln() / 3.0_f64.ln();
    (accuracy + method.error_offset_percent).ln()
        + beta * wait.max(method.instant_wait_seconds).ln()
}

fn detector_codes() -> &'static HashMap<String, String> {
    static CODES: Lazy<HashMap<String, String>> = Lazy::new(|| {
        super::LANGUAGE_DETECTOR
            .as_ref()
            .map_or_else(HashMap::new, |d| {
                d.labels
                    .iter()
                    .map(|code| (language_identity(code), code.clone()))
                    .collect()
            })
    });
    &CODES
}

fn requires_language_detector(model: &CatalogModel) -> bool {
    if model.capabilities.language_detection {
        return false;
    }
    let identities: HashSet<String> = model
        .languages
        .iter()
        .map(|code| language_identity(code))
        .collect();
    identities.len() > 1
}

fn compatible_preferences(model: &CatalogModel, preferred: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for preference in preferred {
        if let Some(language) = resolve_model_language(model, preference) {
            let identity = language_identity(language);
            if seen.insert(identity) {
                out.push(language.to_string());
            }
        }
    }
    out
}

fn undetectable_preferences(model: &CatalogModel, preferred: &[String]) -> Vec<String> {
    if !requires_language_detector(model) {
        return Vec::new();
    }
    let codes = detector_codes();
    compatible_preferences(model, preferred)
        .into_iter()
        .filter(|language| !codes.contains_key(&language_identity(language)))
        .collect()
}

struct Candidate<'a> {
    model: &'a CatalogModel,
    error: f64,
    worst_error: f64,
    wait_seconds: f64,
    cpu_wait_seconds: Option<f64>,
    manual: bool,
    score: f64,
}

fn score_models<'a>(
    models: &[&'a CatalogModel],
    languages: &[String],
    method: &super::Methodology,
) -> Vec<Candidate<'a>> {
    let wanted = unique_identities(languages);
    if wanted.is_empty() {
        return Vec::new();
    }
    let mut scored = Vec::new();
    for model in models {
        if !wanted
            .iter()
            .all(|language| model_matches_language(model, language))
        {
            continue;
        }
        let Some(data) = ROOT.results.get(&model.id) else {
            continue;
        };
        let Some(xrt) = data.performance.accelerated.filter(|v| *v > 0.0) else {
            continue;
        };
        let cells: Option<Vec<_>> = wanted
            .iter()
            .map(|language| data.accuracy.get(language))
            .collect();
        let Some(cells) = cells else {
            continue;
        };
        let numeric_errors: Vec<f64> = cells.iter().map(|cell| cell.error).collect();
        let error = geo_mean(&numeric_errors);
        let wait = method.dictation_seconds / xrt;
        let cpu_wait = data
            .performance
            .cpu
            .filter(|v| *v > 0.0)
            .map(|v| method.dictation_seconds / v);
        let worst_error = numeric_errors
            .iter()
            .copied()
            .fold(f64::NEG_INFINITY, f64::max);
        let manual = wanted.len() > 1 && !undetectable_preferences(model, languages).is_empty();
        let score = best_score(
            method,
            error,
            worst_error,
            wait,
            model.capabilities.streaming,
        );
        scored.push(Candidate {
            model,
            error,
            worst_error,
            wait_seconds: wait,
            cpu_wait_seconds: cpu_wait,
            manual,
            score,
        });
    }
    scored
}

struct Recommendation<'a> {
    model: &'a CatalogModel,
    roles: Vec<&'static str>,
}

fn lowest<'b, 'a, F>(
    items: impl IntoIterator<Item = &'b Candidate<'a>>,
    key: F,
) -> Option<&'b Candidate<'a>>
where
    F: Fn(&Candidate<'a>) -> f64,
{
    let mut best: Option<&'b Candidate<'a>> = None;
    for item in items {
        if best.is_none_or(|current| key(item) < key(current)) {
            best = Some(item);
        }
    }
    best
}

fn fallback_recommendation<'a>(
    models: &[&'a CatalogModel],
    languages: &[String],
) -> Vec<Recommendation<'a>> {
    let wanted = unique_identities(languages);
    let speaking: Vec<&CatalogModel> = models
        .iter()
        .copied()
        .filter(|model| {
            wanted
                .iter()
                .all(|language| model_matches_language(model, language))
        })
        .collect();
    let detecting: Vec<&CatalogModel> = speaking
        .iter()
        .copied()
        .filter(|model| wanted.len() == 1 || undetectable_preferences(model, languages).is_empty())
        .collect();
    let pool = if detecting.is_empty() {
        speaking
    } else {
        detecting
    };
    let mut pool = pool;
    pool.sort_by(|left, right| {
        let left_count = wanted
            .iter()
            .filter(|language| model_matches_language(left, language))
            .count();
        let right_count = wanted
            .iter()
            .filter(|language| model_matches_language(right, language))
            .count();
        right_count
            .cmp(&left_count)
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });
    pool.first()
        .map(|model| Recommendation {
            model,
            roles: vec!["best", "fast", "accurate"],
        })
        .into_iter()
        .collect()
}

fn recommend_models<'a>(
    models: &[&'a CatalogModel],
    languages: &[String],
    method: &super::Methodology,
) -> Vec<Recommendation<'a>> {
    if languages.is_empty() {
        return Vec::new();
    }
    let scored = score_models(models, languages, method);
    if scored.is_empty() {
        return fallback_recommendation(models, languages);
    }
    let within_floor: Vec<&Candidate> = scored
        .iter()
        .filter(|candidate| candidate.worst_error < method.max_language_error_percent)
        .collect();
    let detecting_within_floor: Vec<&Candidate> = within_floor
        .iter()
        .copied()
        .filter(|candidate| !candidate.manual)
        .collect();
    let has_usable_model = !within_floor.is_empty();
    let pool: Vec<&Candidate> = if !detecting_within_floor.is_empty() {
        detecting_within_floor
    } else if has_usable_model {
        within_floor
    } else {
        scored.iter().collect()
    };

    let within_overall: Vec<&Candidate> = pool
        .iter()
        .copied()
        .filter(|c| c.wait_seconds <= method.overall_max_wait_seconds)
        .collect();
    let within_accurate: Vec<&Candidate> = pool
        .iter()
        .copied()
        .filter(|c| c.wait_seconds <= method.accurate_max_wait_seconds)
        .collect();
    let overall = if has_usable_model {
        lowest(within_overall, |c| c.score)
            .or_else(|| lowest(within_accurate, |c| c.score))
            .or_else(|| lowest(pool.iter().copied(), |c| c.wait_seconds + c.error / 1000.0))
    } else {
        lowest(pool.iter().copied(), |c| c.worst_error + c.error / 1000.0)
    };

    let on_cpu: Vec<&Candidate> = pool
        .iter()
        .copied()
        .filter(|c| c.cpu_wait_seconds.is_some())
        .collect();
    let within_cpu: Vec<&Candidate> = on_cpu
        .iter()
        .copied()
        .filter(|c| {
            c.cpu_wait_seconds
                .is_some_and(|wait| wait <= method.fast_cpu_max_wait_seconds)
        })
        .collect();
    let fast = if has_usable_model {
        lowest(within_cpu, |c| c.error)
            .or_else(|| {
                lowest(on_cpu.iter().copied(), |c| {
                    c.cpu_wait_seconds.unwrap_or(f64::INFINITY) + c.error / 1000.0
                })
            })
            .or(overall)
    } else {
        overall
    };

    let accurate = if has_usable_model {
        let within: Vec<&Candidate> = pool
            .iter()
            .copied()
            .filter(|c| c.wait_seconds <= method.accurate_max_wait_seconds)
            .collect();
        lowest(within, |c| c.error)
            .or_else(|| lowest(pool.iter().copied(), |c| c.error))
            .or(overall)
    } else {
        overall
    };

    let mut out: Vec<Recommendation> = Vec::new();
    for (candidate, role) in [(overall, "best"), (fast, "fast"), (accurate, "accurate")] {
        let Some(candidate) = candidate else {
            continue;
        };
        if let Some(existing) = out
            .iter_mut()
            .find(|item| item.model.id == candidate.model.id)
        {
            existing.roles.push(role);
        } else {
            out.push(Recommendation {
                model: candidate.model,
                roles: vec![role],
            });
        }
    }
    out
}

fn rank_for(
    languages: &[String],
    tier: &str,
    models: &[&CatalogModel],
    method: &super::Methodology,
) -> HashMap<String, usize> {
    let mut scored: Vec<(String, f64, f64)> = Vec::new();
    for model in models {
        if !languages
            .iter()
            .all(|language| model_matches_language(model, language))
        {
            continue;
        }
        let errors: Option<Vec<f64>> = languages
            .iter()
            .map(|language| error_for_identity(&model.id, &language_identity(language)))
            .collect();
        let Some(errors) = errors else {
            continue;
        };
        let Some(wait) = wait_seconds(model, tier) else {
            continue;
        };
        let error = geo_mean(&errors);
        let worst = errors.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let cost = best_score(method, error, worst, wait, model.capabilities.streaming);
        scored.push((model.id.clone(), worst, cost));
    }
    let eligible: Vec<(String, f64, f64)> = scored
        .iter()
        .filter(|(_, worst, _)| *worst <= method.max_language_error_percent)
        .cloned()
        .collect();
    let mut pool = if eligible.is_empty() {
        scored
    } else {
        eligible
    };
    pool.sort_by(|a, b| a.2.partial_cmp(&b.2).unwrap_or(std::cmp::Ordering::Equal));
    pool.into_iter()
        .enumerate()
        .map(|(index, (id, _, _))| (id, index))
        .collect()
}

struct GroupRow {
    model_id: String,
    role: Option<String>,
    missing: Vec<String>,
    error: Option<f64>,
    wait: Option<f64>,
}

impl GroupRow {
    fn into_advice(self) -> AdviceRow {
        AdviceRow {
            model_id: self.model_id,
            role: self.role,
            missing: self.missing,
            error: self.error,
            wait: self.wait,
        }
    }
}

fn group_models(
    languages: &[String],
    tier: &str,
    models: &[&CatalogModel],
    picks: &[AdvicePick],
    method: &super::Methodology,
) -> AdviceGroups {
    let roles: HashMap<&str, &str> = picks
        .iter()
        .map(|pick| (pick.model_id.as_str(), pick.role.as_str()))
        .collect();
    let rank = rank_for(languages, tier, models, method);
    let rows: Vec<GroupRow> = models
        .iter()
        .map(|model| GroupRow {
            model_id: model.id.clone(),
            role: roles.get(model.id.as_str()).map(|role| (*role).to_string()),
            missing: languages
                .iter()
                .filter(|language| !model_matches_language(model, language))
                .cloned()
                .collect(),
            error: average_error(model, languages),
            wait: wait_seconds(model, tier),
        })
        .collect();

    let pick_rows = picks
        .iter()
        .filter_map(|pick| {
            rows.iter()
                .find(|row| row.model_id == pick.model_id)
                .map(|row| AdviceRow {
                    model_id: row.model_id.clone(),
                    role: row.role.clone(),
                    missing: row.missing.clone(),
                    error: row.error,
                    wait: row.wait,
                })
        })
        .collect();

    let mut others: Vec<GroupRow> = rows
        .iter()
        .filter(|row| row.role.is_none() && row.missing.is_empty())
        .map(|row| GroupRow {
            model_id: row.model_id.clone(),
            role: row.role.clone(),
            missing: row.missing.clone(),
            error: row.error,
            wait: row.wait,
        })
        .collect();
    others.sort_by(|a, b| {
        let score = |row: &GroupRow| -> f64 {
            rank.get(&row.model_id)
                .map(|index| *index as f64)
                .unwrap_or(100.0 + row.error.unwrap_or(99.0))
        };
        score(a)
            .partial_cmp(&score(b))
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let mut partial: Vec<GroupRow> = rows
        .iter()
        .filter(|row| row.role.is_none() && !row.missing.is_empty())
        .map(|row| GroupRow {
            model_id: row.model_id.clone(),
            role: row.role.clone(),
            missing: row.missing.clone(),
            error: row.error,
            wait: row.wait,
        })
        .collect();
    partial.sort_by(|a, b| {
        a.missing.len().cmp(&b.missing.len()).then_with(|| {
            a.error
                .unwrap_or(99.0)
                .partial_cmp(&b.error.unwrap_or(99.0))
                .unwrap_or(std::cmp::Ordering::Equal)
        })
    });

    AdviceGroups {
        picks: pick_rows,
        others: others.into_iter().map(GroupRow::into_advice).collect(),
        partial: partial.into_iter().map(GroupRow::into_advice).collect(),
    }
}

pub fn advice(languages: &[String], tier: &str) -> CatalogAdvice {
    let tier = if tier == "cpu" { "cpu" } else { "accelerated" };
    let method = &ROOT.methodology;
    let curated = curated_asr_models(&ROOT);
    let recommended = recommend_models(&curated, languages, method);
    let mut picks: Vec<AdvicePick> = Vec::new();
    for rec in recommended {
        let role = if rec.roles.contains(&"best") {
            "pick"
        } else if rec.roles.contains(&"fast") {
            "faster"
        } else if rec.roles.contains(&"accurate") {
            "accurate"
        } else {
            continue;
        };
        if let Some(existing) = picks.iter_mut().find(|p| p.model_id == rec.model.id) {
            // The strongest role already won: best, then fast, then accurate.
            let _ = existing;
        } else {
            picks.push(AdvicePick {
                model_id: rec.model.id.clone(),
                role: role.to_string(),
            });
        }
    }
    picks.sort_by_key(|pick| match pick.role.as_str() {
        "pick" => 0,
        "faster" => 1,
        _ => 2,
    });

    let groups = group_models(languages, tier, &curated, &picks, method);
    let role_by_model: HashMap<&str, &str> = picks
        .iter()
        .map(|pick| (pick.model_id.as_str(), pick.role.as_str()))
        .collect();

    let mut models = HashMap::new();
    for model in asr_models(&ROOT) {
        let missing: Vec<String> = languages
            .iter()
            .filter(|language| !model_matches_language(model, language))
            .cloned()
            .collect();
        let mut grades = HashMap::new();
        for language in languages {
            grades.insert(language.clone(), grade_for(model, language));
        }
        models.insert(
            model.id.clone(),
            ModelAdvice {
                model_id: model.id.clone(),
                role: role_by_model
                    .get(model.id.as_str())
                    .map(|role| (*role).to_string()),
                missing,
                error: average_error(model, languages),
                wait: wait_seconds(model, tier),
                grades,
                overall: overall_grade(model, languages),
            },
        );
    }

    CatalogAdvice {
        langs: languages.to_vec(),
        tier: tier.to_string(),
        picks,
        groups,
        models,
    }
}

fn language_counts() -> Vec<CatalogLanguageInfo> {
    let mut counts: HashMap<String, usize> = HashMap::new();
    for model in asr_models(&ROOT) {
        let mut seen = HashSet::new();
        for language in &model.languages {
            let identity = language_identity(language);
            if seen.insert(identity.clone()) {
                *counts.entry(identity).or_default() += 1;
            }
        }
    }
    let mut languages: Vec<CatalogLanguageInfo> = counts
        .into_iter()
        .map(|(code, models)| CatalogLanguageInfo { code, models })
        .collect();
    languages.sort_by(|a, b| b.models.cmp(&a.models).then_with(|| a.code.cmp(&b.code)));
    languages
}

fn is_weak_identity(identity: &str) -> bool {
    let threshold = ROOT.methodology.max_language_error_percent;
    let mut min_error: Option<f64> = None;
    for model in asr_models(&ROOT).filter(|m| m.curated) {
        if !model_matches_language(model, identity) {
            continue;
        }
        if let Some(error) = error_for_identity(&model.id, identity) {
            min_error = Some(min_error.map_or(error, |current| current.min(error)));
        }
    }
    min_error.is_none_or(|error| error >= threshold)
}

fn weak_languages() -> Vec<String> {
    let mut identities: Vec<String> = asr_models(&ROOT)
        .flat_map(|model| {
            model
                .languages
                .iter()
                .map(|code| language_identity(code))
                .collect::<Vec<_>>()
        })
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    identities.retain(|identity| is_weak_identity(identity));
    identities.sort();
    identities
}

/// Language codes/names are localized in the webview, but whether a language
/// has a good curated model is catalog data and is computed here.
#[allow(dead_code)]
pub fn is_weak_language(language: &str) -> bool {
    is_weak_identity(&language_identity(language))
}

pub fn bootstrap(languages: &[String], tier: &str) -> CatalogBootstrap {
    let models = asr_models(&ROOT).map(model_info).collect();
    let language_detector =
        super::LANGUAGE_DETECTOR
            .as_ref()
            .map(|detector| LanguageDetectorInfo {
                size_bytes: detector.size_bytes,
            });
    CatalogBootstrap {
        models,
        languages: language_counts(),
        weak_languages: weak_languages(),
        language_detector,
        advice: advice(languages, tier),
    }
}

pub fn advice_json(languages: &[String], tier: &str) -> String {
    serde_json::to_string(&advice(languages, tier))
        .unwrap_or_else(|_| "{\"langs\":[],\"tier\":\"accelerated\",\"picks\":[],\"groups\":{\"picks\":[],\"others\":[],\"partial\":[]},\"models\":{}}".to_string())
}

pub fn bootstrap_script(languages: &[String], tier: &str) -> String {
    let json =
        serde_json::to_string(&bootstrap(languages, tier)).unwrap_or_else(|_| "null".to_string());
    format!("window.__FLOW_CATALOG__ = {json};")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn langs(codes: &[&str]) -> Vec<String> {
        codes.iter().map(|code| code.to_string()).collect()
    }

    #[test]
    fn grades_cover_each_band_and_minus_sign() {
        assert_eq!(accuracy_grade(2.0).label, "A+");
        assert_eq!(accuracy_grade(4.8).label, "A−");
        assert_eq!(accuracy_grade(5.0).letter, "B");
        assert_eq!(accuracy_grade(12.0).letter, "C");
        assert_eq!(accuracy_grade(25.0).letter, "D");
        assert_eq!(accuracy_grade(30.0).letter, "F");
        assert!(accuracy_grade(4.8).label.contains('−'));
    }

    #[test]
    fn english_has_picks_and_advice_for_every_asr_model() {
        let advice = advice(&langs(&["en"]), "accelerated");
        assert_eq!(advice.langs, vec!["en"]);
        assert!(!advice.picks.is_empty());
        assert_eq!(advice.picks[0].role, "pick");
        assert!(advice.picks.len() >= 2);
        assert!(!advice.groups.picks.is_empty());
        let model_count = asr_models(&ROOT).count();
        assert_eq!(advice.models.len(), model_count);
        for pick in &advice.picks {
            let row = advice.models.get(&pick.model_id).expect("pick is graded");
            assert_eq!(row.role.as_deref(), Some(pick.role.as_str()));
            assert!(!row.grades.is_empty());
        }
    }

    #[test]
    fn languages_without_curated_support_are_weak() {
        assert!(is_weak_language("xx-does-not-exist"));
        assert!(!is_weak_language("en"));
    }

    #[test]
    fn bootstrap_contains_models_languages_and_advice() {
        let boot = bootstrap(&langs(&["en", "hi"]), "cpu");
        assert!(!boot.models.is_empty());
        assert!(!boot.languages.is_empty());
        assert!(boot.language_detector.is_some());
        assert_eq!(boot.advice.langs, vec!["en", "hi"]);
        assert_eq!(boot.advice.tier, "cpu");
    }

    fn close(left: f64, right: f64) {
        assert!((left - right).abs() < 1e-9, "expected {right}, got {left}");
    }

    fn ids(rows: &[AdviceRow]) -> Vec<&str> {
        rows.iter().map(|row| row.model_id.as_str()).collect()
    }

    fn picks(advice: &CatalogAdvice) -> Vec<(&str, &str)> {
        advice
            .picks
            .iter()
            .map(|pick| (pick.model_id.as_str(), pick.role.as_str()))
            .collect()
    }

    /// Expected values come from `@handy-computer/models` recommend/grade.
    #[test]
    fn advice_matches_the_original_package() {
        let accelerated = advice(&langs(&["en"]), "accelerated");
        assert_eq!(
            picks(&accelerated),
            vec![
                ("parakeet-unified-en-0.6b", "pick"),
                ("Qwen3-ASR-1.7B", "accurate"),
            ]
        );
        assert_eq!(
            ids(&accelerated.groups.others)[..8],
            [
                "cohere-transcribe-2.0-nano",
                "parakeet-tdt-0.6b-v2",
                "parakeet-ultra",
                "cohere-transcribe-2.0",
                "granite-speech-5.0-470m-turboctc",
                "parakeet-tdt-0.6b-v3",
                "canary-1b-v2",
                "Qwen3-ASR-0.6B",
            ]
        );
        assert_eq!(
            ids(&accelerated.groups.partial),
            vec!["gigaam-v3-e2e-ctc", "gigaam-v3-e2e-rnnt"]
        );
        let best = accelerated
            .models
            .get("parakeet-unified-en-0.6b")
            .expect("pick is graded");
        assert_eq!(best.role.as_deref(), Some("pick"));
        close(best.error.unwrap(), 3.99);
        close(best.wait.unwrap(), 1.186_708_860_759_493_6);
        assert_eq!(best.grades["en"].label, "A−");
        assert_eq!(best.overall.label, "A−");

        let cpu = advice(&langs(&["en"]), "cpu");
        assert_eq!(picks(&cpu), picks(&accelerated));
        assert_eq!(
            ids(&cpu.groups.others)[..8],
            [
                "cohere-transcribe-2.0-nano",
                "parakeet-tdt-0.6b-v2",
                "granite-speech-5.0-470m-turboctc",
                "parakeet-ultra",
                "cohere-transcribe-2.0",
                "parakeet-tdt-0.6b-v3",
                "canary-1b-v2",
                "canary-180m-flash",
            ]
        );
        close(
            cpu.models["parakeet-unified-en-0.6b"].wait.unwrap(),
            2.149_767_108_563_239,
        );

        let hindi = advice(&langs(&["hi", "en"]), "accelerated");
        assert_eq!(
            picks(&hindi),
            vec![
                ("nemotron-3.5-asr-streaming-0.6b", "pick"),
                ("Qwen3-ASR-1.7B", "accurate"),
            ]
        );
        assert_eq!(
            ids(&hindi.groups.others)[..8],
            [
                "Qwen3-ASR-0.6B",
                "Voxtral-Mini-3B-2507",
                "whisper-large-v3-turbo",
                "whisper-large-v3",
                "Voxtral-Mini-4B-Realtime-2602",
                "Fun-ASR-MLT-Nano-2512",
                "whisper-medium",
                "whisper-small",
            ]
        );
        let nemotron = &hindi.models["nemotron-3.5-asr-streaming-0.6b"];
        close(nemotron.error.unwrap(), 8.247_363_214_991_807);
        close(nemotron.wait.unwrap(), 1.750_802_451_123_431_5);
        assert_eq!(nemotron.grades["hi"].label, "B−");
        assert_eq!(nemotron.grades["en"].label, "B");
        assert_eq!(nemotron.overall.label, "B−");
        let cohere = &hindi.models["cohere-transcribe-2.0"];
        assert_eq!(cohere.missing, vec!["hi"]);
        assert!(cohere.error.is_none());
        assert_eq!(cohere.grades["hi"].label, "—");
        assert_eq!(cohere.grades["hi"].unsupported, Some(true));
        assert_eq!(cohere.overall.label, "—");

        let chinese = advice(&langs(&["zh", "en"]), "accelerated");
        assert_eq!(
            picks(&chinese),
            vec![
                ("cohere-transcribe-2.0", "pick"),
                ("cohere-transcribe-2.0-nano", "faster"),
                ("Qwen3-ASR-1.7B", "accurate"),
            ]
        );
        assert_eq!(
            ids(&chinese.groups.others)[..8],
            [
                "Qwen3-ASR-0.6B",
                "Fun-ASR-MLT-Nano-2512",
                "Fun-ASR-Nano-2512",
                "SenseVoiceSmall",
                "cohere-transcribe-03-2026",
                "whisper-large-v3-turbo",
                "whisper-large-v3",
                "Breeze-ASR-25",
            ]
        );
        let cohere_zh = &chinese.models["cohere-transcribe-2.0"];
        close(cohere_zh.error.unwrap(), 4.995_007_507_501_866);
        assert_eq!(cohere_zh.grades["zh"].label, "B");
        assert_eq!(cohere_zh.grades["en"].label, "A");
        assert_eq!(cohere_zh.overall.label, "A−");

        let europe = advice(&langs(&["fr", "de"]), "accelerated");
        assert_eq!(
            picks(&europe),
            vec![
                ("parakeet-ultra", "pick"),
                ("cohere-transcribe-2.0", "accurate"),
            ]
        );
        assert_eq!(
            ids(&europe.groups.partial)[..8],
            [
                "parakeet-unified-en-0.6b",
                "parakeet-tdt-0.6b-v2",
                "Fun-ASR-MLT-Nano-2512",
                "canary-qwen-2.5b",
                "cohere-transcribe-arabic-07-2026",
                "Fun-ASR-Nano-2512",
                "gigaam-v3-e2e-ctc",
                "gigaam-v3-e2e-rnnt",
            ]
        );
        let ultra = &europe.models["parakeet-ultra"];
        close(ultra.error.unwrap(), 4.619_826_836_581_648);
        assert_eq!(ultra.grades["fr"].label, "A−");
        assert_eq!(ultra.grades["de"].label, "A−");

        let unknown = advice(&langs(&["xx"]), "accelerated");
        assert!(unknown.picks.is_empty());
        assert!(unknown.groups.others.is_empty());
        assert!(unknown.groups.picks.is_empty());
        assert_eq!(
            ids(&unknown.groups.partial)[..8],
            [
                "cohere-transcribe-2.0",
                "cohere-transcribe-2.0-nano",
                "parakeet-unified-en-0.6b",
                "nemotron-3.5-asr-streaming-0.6b",
                "canary-180m-flash",
                "cohere-transcribe-03-2026",
                "whisper-medium",
                "Voxtral-Mini-4B-Realtime-2602",
            ]
        );
    }
}
