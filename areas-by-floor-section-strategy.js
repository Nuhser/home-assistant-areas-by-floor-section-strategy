const STRATEGY_NAME = "areas-by-floor";

const DEFAULTS = {
    title: "Räume",
    icon: "mdi:home-outline",
    unassigned_heading: "Weitere",
    navigation_path: "/new-overview/{slug}",
    alert_classes: ["door", "window", "motion"],
    sensor_classes: ["temperature"],
    column_span: 2,
    header_buttons: [
        {
            entity: "light.all_lights",
            icon: "mdi:lightbulb-group",
            text: "Alle Lichter",
        },
        {
            entity: "light.all_decoration_lights",
            icon: "mdi:string-lights",
            text: "Dekoration",
        },
    ],
    hide_unassigned: false,
    floor_order: [],
    area_order: [],
    floors: {},
    areas: {},
};

const UNASSIGNED_ID = "__unassigned__";

const UNAVAILABLE_STATES = ["unavailable", "unknown"];

// Explicit undefined values must not shadow defaults.
const withoutUndefined = (obj) =>
    Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined));

const resolveConfig = (config) => ({ ...DEFAULTS, ...withoutUndefined(config ?? {}) });

const isAvailable = (hass, entityId) => {
    const state = hass.states[entityId];
    return state !== undefined && !UNAVAILABLE_STATES.includes(state.state);
};

// "Lower Bathroom" -> "lower_bathroom"
const slugify = (text) =>
    text
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");

const floorIcon = (config, floor) => {
    const customIcon = config.floors[floor.floor_id]?.icon;
    if (customIcon) return customIcon;
    if (floor.icon) return floor.icon;
    const level = floor.level;
    if (level === null || level === undefined) return "mdi:home-floor-0";
    if (level < 0) return `mdi:home-floor-negative-${Math.min(-level, 3)}`;
    return level <= 3 ? `mdi:home-floor-${level}` : "mdi:home-floor-l";
};

const compareByName = (a, b) => a.name.localeCompare(b.name);

// Stable: items missing from `order` keep their incoming relative order, after the listed ones.
const sortByOrder = (items, order, idOf) => {
    const rank = (item) => {
        const index = order.indexOf(idOf(item));
        return index < 0 ? order.length : index;
    };
    return [...items].sort((a, b) => rank(a) - rank(b));
};

const orderedGroupIds = (config, hass) => {
    const floors = Object.values(hass.floors ?? {}).sort(
        (a, b) => (a.level ?? Infinity) - (b.level ?? Infinity) || compareByName(a, b)
    );
    return sortByOrder(
        [...floors.map((floor) => floor.floor_id), UNASSIGNED_ID],
        config.floor_order,
        (id) => id
    );
};

const areasOfGroup = (config, hass, groupId) =>
    sortByOrder(
        Object.values(hass.areas)
            .filter((area) =>
                groupId === UNASSIGNED_ID
                    ? !area.floor_id || !hass.floors?.[area.floor_id]
                    : area.floor_id === groupId
            )
            .sort(compareByName),
        config.area_order,
        (area) => area.area_id
    );

const isFloorHidden = (config, floorId) => !!config.floors[floorId]?.hide;

const visibleAreas = (config, hass) =>
    Object.values(hass.areas).filter(
        (area) =>
            !config.areas[area.area_id]?.hide &&
            !(area.floor_id && isFloorHidden(config, area.floor_id))
    );

const areaSlug = (config, area) =>
    config.areas[area.area_id]?.slug ?? slugify(area.name);

const areaLightIds = (config, area) => {
    const slug = areaSlug(config, area);
    return [`light.${slug}_decoration_lights`, `light.${slug}_lights`];
};

const candidateEntityIds = (config, hass) => [
    ...config.header_buttons.map((button) => button.entity),
    ...visibleAreas(config, hass).flatMap((area) => areaLightIds(config, area)),
];

const buildHeader = (config, hass) => {
    const badges = config.header_buttons
        .filter((button) => hass.states[button.entity] !== undefined)
        .map((button) => ({
            type: "button",
            icon: button.icon,
            text: button.text,
            color: "accent",
            tap_action: {
                action: "perform-action",
                perform_action: "light.toggle",
                target: { entity_id: button.entity },
                data: { transition: 1 },
            },
            visibility: [
                {
                    condition: "not",
                    conditions: [
                        {
                            condition: "state",
                            entity_id: button.entity,
                            state: UNAVAILABLE_STATES,
                        },
                    ],
                },
            ],
        }));

    return {
        type: "heading",
        heading: config.title,
        heading_style: "title",
        icon: config.icon,
        ...(badges.length ? { badges } : {}),
    };
};

const buildAreaCard = (config, hass, area) => {
    const override = config.areas[area.area_id] ?? {};
    const slug = areaSlug(config, area);
    const navigationPath = (override.navigation_path ?? config.navigation_path)
        .replaceAll("{slug}", slug.replaceAll("_", "-"))
        .replaceAll("{area_id}", area.area_id);

    const controls = areaLightIds(config, area)
        .filter((entityId) => isAvailable(hass, entityId))
        .map((entityId) => ({ entity_id: entityId }));

    return {
        type: "area",
        area: area.area_id,
        ...(override.name ? { name: override.name } : {}),
        display_type: "compact",
        features_position: "inline",
        vertical: false,
        // The area card defaults to half width without features; force equal width.
        grid_options: { columns: 12 },
        alert_classes: config.alert_classes,
        sensor_classes: override.sensor_classes ?? config.sensor_classes,
        ...(controls.length
            ? { features: [{ type: "area-controls", controls }] }
            : {}),
        ...(navigationPath
            ? { tap_action: { action: "navigate", navigation_path: navigationPath } }
            : {}),
    };
};

class AreasByFloorSectionStrategy extends HTMLElement {
    static async generate(rawConfig, hass) {
        const config = resolveConfig(rawConfig);
        const cards = [buildHeader(config, hass)];

        for (const groupId of orderedGroupIds(config, hass)) {
            const isUnassigned = groupId === UNASSIGNED_ID;
            if (isUnassigned ? config.hide_unassigned : isFloorHidden(config, groupId)) {
                continue;
            }
            const groupAreas = areasOfGroup(config, hass, groupId).filter(
                (area) => !config.areas[area.area_id]?.hide
            );
            if (!groupAreas.length) continue;

            const floor = isUnassigned ? undefined : hass.floors[groupId];
            const icon = floor ? floorIcon(config, floor) : undefined;
            cards.push({
                type: "heading",
                heading: floor
                    ? config.floors[groupId]?.name || floor.name
                    : config.unassigned_heading,
                heading_style: "subtitle",
                ...(icon ? { icon } : {}),
            });
            cards.push(...groupAreas.map((area) => buildAreaCard(config, hass, area)));
        }

        return { type: "grid", column_span: config.column_span, cards };
    }

    // Replaces the default registry trigger, so registries are compared here too.
    static shouldRegenerate(rawConfig, oldHass, newHass) {
        if (
            oldHass.areas !== newHass.areas ||
            oldHass.floors !== newHass.floors ||
            oldHass.entities !== newHass.entities
        ) {
            return true;
        }
        const config = resolveConfig(rawConfig);
        return candidateEntityIds(config, newHass).some(
            (entityId) =>
                isAvailable(oldHass, entityId) !== isAvailable(newHass, entityId)
        );
    }

    static getStubConfig() {
        return { type: `custom:${STRATEGY_NAME}` };
    }

    static getConfigElement() {
        return document.createElement(`${STRATEGY_NAME}-strategy-editor`);
    }
}

const ALERT_CLASS_OPTIONS = [
    "battery", "carbon_monoxide", "cold", "connectivity", "door", "garage_door",
    "gas", "heat", "light", "lock", "moisture", "motion", "moving", "occupancy",
    "opening", "plug", "power", "presence", "problem", "running", "safety",
    "smoke", "sound", "tamper", "update", "vibration", "window",
];

const SENSOR_CLASS_OPTIONS = [
    "temperature", "humidity", "illuminance", "carbon_dioxide", "pressure",
    "power", "energy", "voltage", "current", "battery", "pm25", "aqi",
];

const classSelector = (options) => ({
    select: { multiple: true, custom_value: true, reorder: true, mode: "dropdown", options },
});

const GLOBAL_SCHEMA = [
    { name: "title", selector: { text: {} } },
    { name: "icon", selector: { icon: {} } },
    { name: "column_span", selector: { number: { min: 1, max: 4, mode: "box" } } },
    { name: "unassigned_heading", selector: { text: {} } },
    { name: "hide_unassigned", selector: { boolean: {} } },
    { name: "navigation_disabled", selector: { boolean: {} } },
    { name: "navigation_path", selector: { text: {} } },
    { name: "alert_classes", selector: classSelector(ALERT_CLASS_OPTIONS) },
    { name: "sensor_classes", selector: classSelector(SENSOR_CLASS_OPTIONS) },
];

const FLOOR_SCHEMA = [
    { name: "hide", selector: { boolean: {} } },
    { name: "name", selector: { text: {} } },
    { name: "icon", selector: { icon: {} } },
];

const AREA_SCHEMA = [
    { name: "hide", selector: { boolean: {} } },
    { name: "name", selector: { text: {} } },
    { name: "slug", selector: { text: {} } },
    { name: "navigation_disabled", selector: { boolean: {} } },
    { name: "navigation_path", selector: { text: {} } },
    { name: "sensors_disabled", selector: { boolean: {} } },
    { name: "sensor_classes", selector: classSelector(SENSOR_CLASS_OPTIONS) },
];

const BUTTON_SCHEMA = [
    { name: "entity", selector: { entity: { domain: "light" } } },
    { name: "icon", selector: { icon: {} } },
    { name: "text", selector: { text: {} } },
];

const EDITOR_LABELS = {
    title: "Title",
    icon: "Icon",
    column_span: "Column span",
    unassigned_heading: "Heading for areas without a floor",
    hide_unassigned: "Hide areas without a floor",
    navigation_disabled: "Disable navigation on tap",
    navigation_path: "Navigation path ({slug}, {area_id})",
    alert_classes: "Alert classes",
    sensor_classes: "Sensor classes",
    hide: "Hide",
    name: "Name (empty = original)",
    slug: "Slug (empty = derived from name)",
    sensors_disabled: "Show no sensors",
    entity: "Light entity",
    text: "Text",
};

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Keeps only the keys whose value differs between the old and new form state.
const changedKeys = (previous, next) =>
    Object.fromEntries(
        Object.entries(next).filter(([key, value]) => !sameJson(previous[key], value))
    );

const navigationPatch = (value) => ({
    navigation_path: value.navigation_disabled ? "" : value.navigation_path,
});

const globalPatch = (value) => ({
    title: value.title,
    icon: value.icon,
    column_span: value.column_span,
    unassigned_heading: value.unassigned_heading,
    hide_unassigned: value.hide_unassigned,
    alert_classes: value.alert_classes,
    sensor_classes: value.sensor_classes,
    ...navigationPatch(value),
});

const ARROW_UP_PATH = "M13,20H11V8L5.5,13.5L4.08,12.08L12,4.16L19.92,12.08L18.5,13.5L13,8V20Z";
const ARROW_DOWN_PATH = "M11,4H13V16L18.5,10.5L19.92,11.92L12,19.84L4.08,11.92L5.5,10.5L11,16V4Z";

const moveIndex = (list, index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= list.length) return list;
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    return next;
};

class AreasByFloorStrategyEditor extends HTMLElement {
    _expanded = new Set(["general"]);

    setConfig(config) {
        this._config = config;
        this._build();
        this._sync();
    }

    set hass(hass) {
        this._hass = hass;
        const wasBuilt = this._built;
        this._build();
        if (!wasBuilt) this._sync();
        for (const { form } of this._allForms()) form.hass = hass;
    }

    _allForms() {
        return [
            ...(this._forms ?? []),
            ...(this._buttonForms ?? []),
            ...(this._floorForms ?? []),
            ...(this._areaForms ?? []),
        ];
    }

    _emit(patch) {
        const config = withoutUndefined({ ...this._config, ...patch });
        for (const key of ["floors", "areas"]) {
            if (config[key] && !Object.keys(config[key]).length) delete config[key];
        }
        this._config = config;
        this.dispatchEvent(
            new CustomEvent("config-changed", {
                detail: { config },
                bubbles: true,
                composed: true,
            })
        );
    }

    _setOverride(group, id, override) {
        const next = { ...(this._config[group] ?? {}) };
        if (Object.keys(override).length) next[id] = override;
        else delete next[id];
        this._emit({ [group]: next });
    }

    _createForm(parent, schema, getData, onChange) {
        const form = document.createElement("ha-form");
        form.schema = schema;
        form.computeLabel = (item) => EDITOR_LABELS[item.name] ?? item.name;
        form.hass = this._hass;
        form.addEventListener("value-changed", (ev) => {
            ev.stopPropagation();
            onChange(ev.detail.value, getData());
        });
        parent.appendChild(form);
        return { form, getData };
    }

    _createPanel(parent, header, key) {
        const panel = document.createElement("ha-expansion-panel");
        panel.outlined = true;
        panel.header = header;
        panel.expanded = this._expanded.has(key);
        panel.style.display = "block";
        panel.style.marginTop = "8px";
        panel.addEventListener("expanded-changed", (ev) => {
            ev.stopPropagation();
            if (ev.detail.expanded) this._expanded.add(key);
            else this._expanded.delete(key);
        });
        parent.appendChild(panel);
        return panel;
    }

    // Returns the element to fill; `onMove(delta)` is called by the arrow buttons.
    _createRow(parent, index, count, onMove) {
        const row = document.createElement("div");
        row.style.cssText = "display:flex;align-items:center;gap:4px;margin-top:8px";
        const body = document.createElement("div");
        body.style.cssText = "flex:1;min-width:0";
        row.appendChild(body);

        for (const [path, label, delta, disabled] of [
            [ARROW_UP_PATH, "Move up", -1, index === 0],
            [ARROW_DOWN_PATH, "Move down", 1, index === count - 1],
        ]) {
            const button = document.createElement("ha-icon-button");
            button.path = path;
            button.label = label;
            button.disabled = disabled;
            button.addEventListener("click", () => onMove(delta));
            row.appendChild(button);
        }
        parent.appendChild(row);
        return body;
    }

    _groupName(config, groupId) {
        if (groupId === UNASSIGNED_ID) return config.unassigned_heading;
        return config.floors[groupId]?.name || this._hass.floors[groupId].name;
    }

    _build() {
        if (this._built || !this._hass || !this._config) return;
        this._built = true;
        this._forms = [];
        this._buttonForms = [];
        this._floorForms = [];
        this._areaForms = [];

        const root = this._createPanel(this, "General", "general");
        this._forms.push(
            this._createForm(
                root,
                GLOBAL_SCHEMA,
                () => this._globalData(),
                (value, previous) =>
                    this._emit(
                        changedKeys(globalPatch(previous), globalPatch(value))
                    )
            )
        );

        this._buttonsPanel = this._createPanel(this, "Header buttons", "buttons");
        this._floorsPanel = this._createPanel(this, "Floors", "floors");
        this._areasPanel = this._createPanel(this, "Areas", "areas");
        this._renderButtons();
        this._renderOrdered();
    }

    _renderOrdered() {
        const config = resolveConfig(this._config);
        this._orderKey = JSON.stringify([config.floor_order, config.area_order]);
        this._renderFloors(config);
        this._renderAreas(config);
    }

    _renderFloors(config) {
        const panel = this._floorsPanel;
        panel.replaceChildren();
        this._floorForms = [];
        const ids = orderedGroupIds(config, this._hass);

        ids.forEach((id, index) => {
            const body = this._createRow(panel, index, ids.length, (delta) =>
                this._emit({ floor_order: moveIndex(ids, index, delta) })
            );
            if (id === UNASSIGNED_ID) {
                body.textContent = `${config.unassigned_heading} (areas without a floor)`;
                body.style.cssText +=
                    ";padding:12px 16px;border:1px solid var(--divider-color);border-radius:12px";
                return;
            }
            const item = this._createPanel(body, this._groupName(config, id), `floor:${id}`);
            item.style.marginTop = "0";
            this._floorForms.push(
                this._createForm(
                    item,
                    FLOOR_SCHEMA,
                    () => ({ ...(this._config.floors?.[id] ?? {}) }),
                    (value) =>
                        this._setOverride(
                            "floors",
                            id,
                            withoutUndefined({
                                name: value.name,
                                icon: value.icon,
                                hide: value.hide || undefined,
                            })
                        )
                )
            );
        });
    }

    _renderAreas(config) {
        const panel = this._areasPanel;
        panel.replaceChildren();
        this._areaForms = [];
        const groups = orderedGroupIds(config, this._hass).map((id) => ({
            id,
            areas: areasOfGroup(config, this._hass, id),
        }));

        for (const group of groups) {
            if (!group.areas.length) continue;
            const heading = document.createElement("div");
            heading.textContent = this._groupName(config, group.id);
            heading.style.cssText = "font-weight:500;margin-top:16px";
            panel.appendChild(heading);

            group.areas.forEach((area, index) => {
                const body = this._createRow(panel, index, group.areas.length, (delta) => {
                    const moved = moveIndex(group.areas, index, delta);
                    const areaOrder = groups.flatMap((other) =>
                        (other === group ? moved : other.areas).map((a) => a.area_id)
                    );
                    this._emit({ area_order: areaOrder });
                });
                const item = this._createPanel(body, area.name, `area:${area.area_id}`);
                item.style.marginTop = "0";
                this._areaForms.push(
                    this._createForm(
                        item,
                        AREA_SCHEMA,
                        () => this._areaData(area),
                        (value) =>
                            this._setOverride(
                                "areas",
                                area.area_id,
                                this._areaOverride(area, value)
                            )
                    )
                );
            });
        }
    }

    _globalData() {
        const config = resolveConfig(this._config);
        return {
            ...config,
            navigation_disabled: config.navigation_path === "",
            navigation_path: config.navigation_path || undefined,
        };
    }

    _areaData(area) {
        const override = this._config.areas?.[area.area_id] ?? {};
        return {
            hide: override.hide,
            name: override.name,
            slug: override.slug,
            navigation_disabled: override.navigation_path === "",
            navigation_path: override.navigation_path || undefined,
            sensors_disabled:
                Array.isArray(override.sensor_classes) &&
                override.sensor_classes.length === 0,
            sensor_classes: override.sensor_classes?.length
                ? override.sensor_classes
                : undefined,
        };
    }

    _areaOverride(area, value) {
        const current = this._config.areas?.[area.area_id] ?? {};
        let sensorClasses = current.sensor_classes;
        if (value.sensors_disabled) sensorClasses = [];
        else if (value.sensor_classes?.length) sensorClasses = value.sensor_classes;
        else sensorClasses = undefined;

        return withoutUndefined({
            ...current,
            name: value.name,
            slug: value.slug,
            hide: value.hide || undefined,
            sensor_classes: sensorClasses,
            ...navigationPatch(value),
        });
    }

    _buttons() {
        return this._config.header_buttons ?? DEFAULTS.header_buttons;
    }

    _setButtons(buttons) {
        this._emit({ header_buttons: buttons });
    }

    _renderButtons() {
        const container = this._buttonsPanel;
        const buttons = this._buttons();
        container.replaceChildren();
        this._buttonForms = [];

        buttons.forEach((_, index) => {
            const body = this._createRow(container, index, buttons.length, (delta) =>
                this._setButtons(moveIndex(this._buttons(), index, delta))
            );
            body.style.marginBottom = "8px";
            const entry = this._createForm(
                body,
                BUTTON_SCHEMA,
                () => ({ ...this._buttons()[index] }),
                (value) => {
                    const next = [...this._buttons()];
                    next[index] = withoutUndefined(value);
                    this._setButtons(next);
                }
            );
            this._buttonForms.push(entry);

            const remove = document.createElement("ha-button");
            remove.textContent = "Remove button";
            remove.addEventListener("click", () =>
                this._setButtons(this._buttons().filter((_, i) => i !== index))
            );
            body.appendChild(remove);
        });

        const add = document.createElement("ha-button");
        add.textContent = "Add button";
        add.addEventListener("click", () =>
            this._setButtons([...this._buttons(), { entity: "", icon: "mdi:lightbulb", text: "" }])
        );
        container.appendChild(add);
    }

    _sync() {
        if (!this._built) return;
        if (this._buttonForms.length !== this._buttons().length) {
            this._renderButtons();
        }
        const config = resolveConfig(this._config);
        if (this._orderKey !== JSON.stringify([config.floor_order, config.area_order])) {
            this._renderOrdered();
        }
        for (const { form, getData } of this._allForms()) {
            form.data = getData();
        }
    }
}

customElements.define(
    `ll-strategy-section-${STRATEGY_NAME}`,
    AreasByFloorSectionStrategy
);
customElements.define(
    `${STRATEGY_NAME}-strategy-editor`,
    AreasByFloorStrategyEditor
);

window.customStrategies = window.customStrategies || [];
window.customStrategies.push({
    type: STRATEGY_NAME,
    strategyType: "section",
    name: "Areas by floor",
    description: "Area cards grouped by floor, with light controls per area.",
});
