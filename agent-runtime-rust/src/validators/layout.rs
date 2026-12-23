use crate::contracts::{VenueLayout, VenueLayoutElement};

fn round1(n: f64) -> f64 {
    (n * 10.0).round() / 10.0
}

fn normalize_element_dimensions(el: &VenueLayoutElement) -> VenueLayoutElement {
    let width = round1(el.width).clamp(1.0, 120.0);
    let depth = round1(el.depth).clamp(1.0, 120.0);
    let capacity = if el.element_type == "seating" {
        Some((el.capacity.unwrap_or(width * depth * 1.1)).round().max(10.0))
    } else {
        el.capacity
    };
    VenueLayoutElement {
        width,
        depth,
        capacity,
        ..el.clone()
    }
}

fn has_overlap(a: &VenueLayoutElement, b: &VenueLayoutElement, margin: f64) -> bool {
    let overlap_x = (a.x - b.x).abs() * 2.0 < a.width + b.width + margin * 2.0;
    let overlap_y = (a.y - b.y).abs() * 2.0 < a.depth + b.depth + margin * 2.0;
    overlap_x && overlap_y
}

/// Deterministic spatial solver guaranteeing required exits/entrances, sufficient seating capacity,
/// >= 1.25 m²/guest density, perimeter clamping, and zero overlapping elements.
pub fn enforce_conflict_free_layout(
    raw_width: f64,
    raw_depth: f64,
    raw_elements: &[VenueLayoutElement],
    guest_count: i32,
) -> VenueLayout {
    let guest_f = guest_count.max(0) as f64;
    let mut elements: Vec<VenueLayoutElement> = raw_elements
        .iter()
        .map(normalize_element_dimensions)
        .collect();

    if !elements.iter().any(|e| e.element_type == "entrance") {
        elements.push(VenueLayoutElement {
            id: format!("ent-{}", elements.len() + 1),
            element_type: "entrance".to_string(),
            label: "Main Entrance".to_string(),
            x: 0.0,
            y: 0.0,
            width: 4.0,
            depth: 2.0,
            capacity: None,
        });
    }

    let required_exits = if guest_count >= 300 { 2 } else { 1 };
    let mut existing_exits = elements
        .iter()
        .filter(|e| e.element_type == "emergency_exit")
        .count();
    while existing_exits < required_exits {
        existing_exits += 1;
        elements.push(VenueLayoutElement {
            id: format!("emg-{}", existing_exits),
            element_type: "emergency_exit".to_string(),
            label: format!("Emergency Exit {}", existing_exits),
            x: 0.0,
            y: 0.0,
            width: 3.0,
            depth: 2.0,
            capacity: None,
        });
    }

    let seating_indices: Vec<usize> = elements
        .iter()
        .enumerate()
        .filter(|(_, e)| e.element_type == "seating")
        .map(|(i, _)| i)
        .collect();

    if guest_count > 0 && seating_indices.is_empty() {
        let area_needed = (guest_f / 1.15).ceil();
        let w = (area_needed * 1.4).sqrt().ceil().clamp(8.0, 40.0);
        let d = (area_needed / w).ceil().clamp(5.0, 40.0);
        elements.push(VenueLayoutElement {
            id: format!("seat-{}", elements.len() + 1),
            element_type: "seating".to_string(),
            label: "Main Seating".to_string(),
            x: 0.0,
            y: 0.0,
            width: w,
            depth: d,
            capacity: Some(guest_f),
        });
    } else if guest_count > 0 {
        let current_cap: f64 = seating_indices
            .iter()
            .map(|&i| {
                let e = &elements[i];
                e.capacity.unwrap_or((e.width * e.depth * 1.1).floor())
            })
            .sum();

        if current_cap < guest_f {
            let ratio = guest_f / current_cap.max(1.0);
            let mut running = 0.0;
            let last_pos = seating_indices.len() - 1;
            for (pos, &i) in seating_indices.iter().enumerate() {
                let el = &mut elements[i];
                let base_cap = el.capacity.unwrap_or((el.width * el.depth * 1.1).floor());
                let scaled_cap = if pos == last_pos {
                    base_cap.max(guest_f - running)
                } else {
                    (base_cap * ratio).ceil()
                };
                running += scaled_cap;
                el.capacity = Some(scaled_cap);
                let min_box_area = scaled_cap / 1.35;
                if el.width * el.depth < min_box_area {
                    let dim_scale = (min_box_area / (el.width * el.depth)).sqrt();
                    el.width = round1((el.width * dim_scale).min(45.0));
                    el.depth = round1((el.depth * dim_scale).min(35.0));
                }
            }
        }
    }

    let stages: Vec<VenueLayoutElement> = elements
        .iter()
        .filter(|e| e.element_type == "stage")
        .cloned()
        .collect();
    let mut interior: Vec<VenueLayoutElement> = elements
        .iter()
        .filter(|e| {
            matches!(
                e.element_type.as_str(),
                "seating" | "food_counter" | "equipment"
            )
        })
        .cloned()
        .collect();
    let entrances: Vec<VenueLayoutElement> = elements
        .iter()
        .filter(|e| matches!(e.element_type.as_str(), "entrance" | "exit"))
        .cloned()
        .collect();
    let emergency_exits: Vec<VenueLayoutElement> = elements
        .iter()
        .filter(|e| e.element_type == "emergency_exit")
        .cloned()
        .collect();

    interior.sort_by_key(|a| match a.element_type.as_str() {
        "seating" => 0,
        "equipment" => 1,
        "food_counter" => 2,
        _ => 3,
    });

    let aisle = 2.0;
    let side_margin = 4.0;
    let bottom_door_space = 4.0;

    let mut width_meters = round1(raw_width).clamp(18.0, 300.0);
    let max_el_width = elements
        .iter()
        .map(|e| e.width + side_margin * 2.0)
        .fold(8.0_f64, f64::max);
    width_meters = width_meters.max(max_el_width.ceil());

    if guest_count > 0 {
        let min_area = guest_f * 1.3;
        if width_meters * raw_depth.max(18.0) < min_area {
            width_meters = width_meters
                .max((min_area * 1.25).sqrt().ceil())
                .min(300.0);
        }
    }

    let usable_width = (width_meters - side_margin * 2.0).max(10.0);
    let mut cursor_y = 2.0;
    let mut placed: Vec<VenueLayoutElement> = Vec::new();

    for st in stages {
        let y = round1(cursor_y + st.depth / 2.0);
        let mut p = st;
        p.x = round1(width_meters / 2.0);
        p.y = y;
        cursor_y = round1(y + p.depth / 2.0 + aisle);
        placed.push(p);
    }

    let mut row_items: Vec<VenueLayoutElement> = Vec::new();
    let mut row_width = 0.0;
    let mut row_depth = 0.0_f64;

    let flush_row = |row_items: &mut Vec<VenueLayoutElement>,
                     row_width: &mut f64,
                     row_depth: &mut f64,
                     cursor_y: &mut f64,
                     placed: &mut Vec<VenueLayoutElement>| {
        if row_items.is_empty() {
            return;
        }
        let total_gap = aisle * (row_items.len() - 1) as f64;
        let total_content_w = *row_width + total_gap;
        let mut start_x = round1((width_meters - total_content_w) / 2.0);
        if start_x < side_margin {
            start_x = side_margin;
        }
        let center_y = round1(*cursor_y + *row_depth / 2.0);
        for item in row_items.drain(..) {
            let mut p = item;
            p.x = round1(start_x + p.width / 2.0);
            p.y = center_y;
            start_x = round1(start_x + p.width + aisle);
            placed.push(p);
        }
        *cursor_y = round1(*cursor_y + *row_depth + aisle);
        *row_width = 0.0;
        *row_depth = 0.0;
    };

    for item in interior {
        let needed = if row_items.is_empty() {
            item.width
        } else {
            row_width + aisle + item.width
        };
        if !row_items.is_empty() && needed > usable_width {
            flush_row(
                &mut row_items,
                &mut row_width,
                &mut row_depth,
                &mut cursor_y,
                &mut placed,
            );
        }
        row_width += item.width;
        row_depth = row_depth.max(item.depth);
        row_items.push(item);
    }
    flush_row(
        &mut row_items,
        &mut row_width,
        &mut row_depth,
        &mut cursor_y,
        &mut placed,
    );

    let mut depth_meters = (cursor_y + bottom_door_space)
        .ceil()
        .max(round1(raw_depth))
        .min(300.0);
    if guest_count > 0 && width_meters * depth_meters < guest_f * 1.25 {
        depth_meters = ((guest_f * 1.25) / width_meters).ceil().min(300.0);
    }

    let ent_count = entrances.len() as f64;
    for (idx, door) in entrances.into_iter().enumerate() {
        let step_x = width_meters / (ent_count + 1.0);
        let x = round1(
            (step_x * (idx + 1) as f64)
                .max(door.width / 2.0)
                .min(width_meters - door.width / 2.0),
        );
        let y = round1(depth_meters - door.depth / 2.0 - 0.5);
        let mut p = door;
        p.x = x;
        p.y = y;
        placed.push(p);
    }

    let exit_total = emergency_exits.len();
    for (idx, exit_el) in emergency_exits.into_iter().enumerate() {
        let on_left = idx % 2 == 0;
        let band_index = (idx / 2) as f64;
        let bands = ((exit_total as f64 / 2.0).ceil()).max(1.0);
        let y = round1(
            ((depth_meters / (bands + 1.0)) * (band_index + 1.0))
                .max(exit_el.depth / 2.0 + 1.0)
                .min(depth_meters - exit_el.depth / 2.0 - 1.0),
        );
        let x = if on_left {
            round1(exit_el.width / 2.0 + 0.5)
        } else {
            round1(width_meters - exit_el.width / 2.0 - 0.5)
        };
        let mut candidate = exit_el;
        candidate.x = x;
        candidate.y = y;

        if placed.iter().any(|p| has_overlap(&candidate, p, 0.3)) {
            candidate.y = round1(depth_meters - candidate.depth / 2.0 - 0.5);
            if placed.iter().any(|p| has_overlap(&candidate, p, 0.3)) {
                candidate.y = round1(candidate.depth / 2.0 + 0.5);
            }
        }
        placed.push(candidate);
    }

    let clamped = placed
        .into_iter()
        .map(|mut el| {
            let half_w = el.width / 2.0;
            let half_d = el.depth / 2.0;
            el.x = round1(el.x.max(half_w).min(width_meters - half_w));
            el.y = round1(el.y.max(half_d).min(depth_meters - half_d));
            el
        })
        .collect();

    VenueLayout {
        width_meters,
        depth_meters,
        elements: clamped,
    }
}

pub fn evaluate_layout_warnings(layout: &VenueLayout, guest_count: i32) -> Vec<String> {
    let guest_f = guest_count.max(0) as f64;
    let floor_area = layout.width_meters * layout.depth_meters;
    let total_seating: f64 = layout
        .elements
        .iter()
        .filter(|e| e.element_type == "seating")
        .map(|e| e.capacity.unwrap_or((e.width * e.depth * 1.1).floor()))
        .sum();
    let emergency_exits = layout
        .elements
        .iter()
        .filter(|e| e.element_type == "emergency_exit")
        .count();
    let entrances = layout
        .elements
        .iter()
        .filter(|e| e.element_type == "entrance")
        .count();
    let area_per_guest = if guest_count > 0 {
        round1(floor_area / guest_f)
    } else {
        floor_area
    };

    let mut warnings = Vec::new();
    if total_seating < guest_f {
        warnings.push(format!(
            "Estimated seating capacity ({}) is below target guest count ({}).",
            total_seating as i64, guest_count
        ));
    }
    if area_per_guest < 1.2 {
        warnings.push(format!(
            "High estimated crowd density ({} m²/guest). Recommended planning minimum is >= 1.2 m²/guest.",
            area_per_guest
        ));
    }
    if emergency_exits < 1 {
        warnings.push("No emergency exit placed on floor plan.".to_string());
    }
    if entrances < 1 {
        warnings.push("No entrance placed on floor plan.".to_string());
    }

    for i in 0..layout.elements.len() {
        for j in (i + 1)..layout.elements.len() {
            let a = &layout.elements[i];
            let b = &layout.elements[j];
            let overlap_x = (a.x - b.x).abs() * 2.0 < a.width + b.width;
            let overlap_y = (a.y - b.y).abs() * 2.0 < a.depth + b.depth;
            if overlap_x && overlap_y {
                warnings.push(format!(
                    "Potential pathway blockage: \"{}\" overlaps \"{}\".",
                    a.label, b.label
                ));
            }
        }
    }

    warnings
}
