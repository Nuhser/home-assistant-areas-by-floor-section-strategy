# Areas by Floor Section Strategy (`custom:areas-by-floor`)

> [!WARNING]
> This repository is built around my setup using dynamic light groups with template lights (see [my blueprints](https://github.com/Nuhser/Home-Assistant-Blueprints)).
>
> If your setup differs, this strategy might not work as expected or at all.

A section strategy that shows one area card per area, grouped by floor. Each area card gets light controls for `light.<slug>_lights` and `light.<slug>_decoration_lights`, shown only while those entities are available. `<slug>` is derived from the area **name** (for example "Lower Bathroom" becomes `lower_bathroom`), not from the area ID.

## Installation

[![Open your Home Assistant instance and open a repository in the Marketplace.](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=Nuhser&repository=home-assistant-areas-by-floor-section-strategy)

### Manually

1. In HACS, open the menu, choose **Custom repositories**, add this repository with the type **Dashboard**.
2. Download it and reload the browser.

## Usage

In a sections view, add a section via **Automatic section** under **Community sections**, or use YAML:

```yaml
sections:
  - strategy:
      type: custom:areas-by-floor
      areas:
        terrasse:
          name: Balkon
          navigation_path: ""
          sensor_classes: []
        kuche:
          name: Küche
```

## Options

| Option | Default | Description |
| --- | --- | --- |
| `title` | `Räume` | Section heading. |
| `icon` | `mdi:home-outline` | Section heading icon. |
| `unassigned_heading` | `Weitere` | Heading for areas without a floor. |
| `navigation_path` | `/new-overview/{slug}` | Tap target of area cards. `{slug}` is the hyphenated slug, `{area_id}` the area ID. Empty disables navigation. |
| `alert_classes` | `door`, `window`, `motion` | Alert classes of the area cards. |
| `sensor_classes` | `temperature` | Sensor classes of the area cards. |
| `column_span` | `2` | Column span of the section. |
| `header_buttons` | all lights, decoration lights | List of `{entity, icon, text}` toggle buttons in the heading. Empty list disables them. |
| `hide_unassigned` | `false` | Hide areas without a floor. |
| `floor_order` | `[]` | Floor IDs in display order; use `__unassigned__` for the group of areas without a floor. Unlisted floors follow in the default order (by level, then name), the unassigned group last. |
| `area_order` | `[]` | Area IDs in display order, applied within each floor. Unlisted areas follow, sorted by name. |
| `floors` | `{}` | Per-floor overrides by floor ID: `name`, `icon`, `hide`. Hiding a floor also hides its areas. |
| `areas` | `{}` | Per-area overrides by area ID: `name`, `slug`, `navigation_path`, `sensor_classes`, `hide`. |

All options can be edited in the UI editor of the strategy (General, Header buttons, Floors, Areas). Floors, areas and header buttons are reordered with the arrow buttons; `alert_classes`, `sensor_classes` and `header_buttons` follow their list order.
