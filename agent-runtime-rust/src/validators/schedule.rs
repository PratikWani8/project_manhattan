use crate::contracts::{ScheduleActivity, ScheduleConflict};

pub fn time_to_minutes(hhmm: &str) -> i32 {
    let mut parts = hhmm.split(':');
    let Some(h_str) = parts.next() else {
        return -1;
    };
    let Some(m_str) = parts.next() else {
        return -1;
    };
    if parts.next().is_some() {
        return -1;
    }
    let (Ok(h), Ok(m)) = (h_str.parse::<i32>(), m_str.parse::<i32>()) else {
        return -1;
    };
    if h < 0 || h > 23 || m < 0 || m > 59 {
        return -1;
    }
    h * 60 + m
}

/// Validates minute-level activity windows, same-date overlaps, and exclusive resource collisions.
pub fn validate_schedule(
    activities: &[ScheduleActivity],
    event_start_time: &str,
    event_end_time: &str,
) -> Vec<ScheduleConflict> {
    let mut conflicts = Vec::new();
    let ev_start = time_to_minutes(event_start_time);
    let ev_end = time_to_minutes(event_end_time);

    for act in activities {
        let s = time_to_minutes(&act.start_time);
        let e = time_to_minutes(&act.end_time);
        if s < 0 || e < 0 || e <= s {
            conflicts.push(ScheduleConflict {
                activity_a_id: act.id.clone(),
                activity_b_id: None,
                activity_a_title: act.title.clone(),
                activity_b_title: None,
                resource: None,
                reason: format!(
                    "Invalid time range ({} - {}) for \"{}\".",
                    act.start_time, act.end_time, act.title
                ),
                severity: "critical".to_string(),
            });
        } else if !act.is_preparation && ev_start >= 0 && ev_end > ev_start && (s < ev_start || e > ev_end)
        {
            conflicts.push(ScheduleConflict {
                activity_a_id: act.id.clone(),
                activity_b_id: None,
                activity_a_title: act.title.clone(),
                activity_b_title: None,
                resource: None,
                reason: format!(
                    "Main event activity \"{}\" ({}-{}) falls outside event window ({}-{}).",
                    act.title, act.start_time, act.end_time, event_start_time, event_end_time
                ),
                severity: "high".to_string(),
            });
        }
    }

    for i in 0..activities.len() {
        for j in (i + 1)..activities.len() {
            let a = &activities[i];
            let b = &activities[j];
            if a.date != b.date {
                continue;
            }
            let s_a = time_to_minutes(&a.start_time);
            let e_a = time_to_minutes(&a.end_time);
            let s_b = time_to_minutes(&b.start_time);
            let e_b = time_to_minutes(&b.end_time);
            if s_a < 0 || e_a <= s_a || s_b < 0 || e_b <= s_b {
                continue;
            }
            if !(s_a < e_b && s_b < e_a) {
                continue;
            }

            let res_a: Vec<String> = a
                .exclusive_resources
                .iter()
                .map(|r| r.trim().to_lowercase())
                .filter(|r| !r.is_empty())
                .collect();
            let res_b: Vec<String> = b
                .exclusive_resources
                .iter()
                .map(|r| r.trim().to_lowercase())
                .filter(|r| !r.is_empty())
                .collect();

            let shared: Vec<String> = res_a
                .into_iter()
                .filter(|r| res_b.contains(r))
                .collect();

            if !shared.is_empty() {
                let joined = shared.join(", ");
                conflicts.push(ScheduleConflict {
                    activity_a_id: a.id.clone(),
                    activity_b_id: Some(b.id.clone()),
                    activity_a_title: a.title.clone(),
                    activity_b_title: Some(b.title.clone()),
                    resource: Some(joined.clone()),
                    reason: format!(
                        "Exclusive resource conflict on [{}] between \"{}\" ({}-{}) and \"{}\" ({}-{}).",
                        joined, a.title, a.start_time, a.end_time, b.title, b.start_time, b.end_time
                    ),
                    severity: "critical".to_string(),
                });
            }
        }
    }

    conflicts
}
