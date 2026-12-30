# History Charts Card

A card for your Home Assistant dashboard with the charts that Domoticz users know: **day, week, month, year and compare**, in the style of Home Assistant.

> **Status: beta (0.1.0-beta.1).** Tested with made-up data in Home Assistant 2026.12.3. Not yet tested in a real home.

![An hour counter: today, this month and this year, with the last 7 days, the last month, the last year and a comparison per year](https://raw.githubusercontent.com/tlpeter/history-charts-card/main/docs/meter.png)

All pictures show made-up data. More pictures: [temperature and humidity](docs/climate.png), [small cards with buttons](docs/cards.png) and [on a phone](docs/phone.png).

## What it shows

You choose the sensors; the card chooses the right charts and puts them below each other.

| | Last 7 days | Last month and last year | Compare |
|---|---|---|---|
| **Electricity, gas, water, hours, …** | bar per hour | bar per day | total per month, quarter or year |
| **Temperature, humidity, power, CO₂, …** | line per 5 minutes | average, lowest and highest per day | average per month, quarter or year |
| **Lamps, switches, doors, …** | when it was on, and a log | – | – |

- Meters also show **today, this month and this year**.
- Temperature and humidity share a chart, with humidity on the right.
- The buttons above a chart (1d, 1w, 3m, …) zoom in. You can also drag with the mouse. **Reset** goes back.
- **Trend** and **Year before** are in the legend. Tap them to switch them on.
- Point at a chart, or tap it, to read the values. With the keyboard: the arrow keys. **Table** shows the same numbers as text.
- Compare only gives a percentage between whole periods, so not for the current month.
- Rather a small card? Choose the layout **One chart, with buttons**.
- English and Dutch, in the language of Home Assistant.

## Installation

Since Home Assistant 2026.11, HACS is built in as the **Marketplace**.

1. Go to **Settings → Marketplace** and choose **Add from link**. Fill in `tlpeter/history-charts-card` and choose the type **Dashboard** if it asks for one.
2. Open **History Charts Card** and choose **Install**. This is a beta, so choose the beta version if it asks.
3. Reload the page in your browser (Ctrl+F5).
4. Open your dashboard, choose **Edit** (the pencil), **Add card**, and search for **History Charts**.
5. Choose the sensors and save.
6. Is the card too narrow? Make the section of your dashboard wider: edit the section and choose a larger width.

![The settings of the card, with a list of sensors and a live example](https://raw.githubusercontent.com/tlpeter/history-charts-card/main/docs/editor.png)

Without the Marketplace: copy `history-charts-card.js` to the folder `www` of Home Assistant, and add `/local/history-charts-card.js` as a **JavaScript module** in **Settings → Dashboards → ⋮ → Resources**.

To undo: remove the card from the dashboard, then remove it in the Marketplace. The card only reads; it changes nothing in Home Assistant.

## Settings

Everything can be done on the screen. In YAML:

```yaml
type: custom:history-charts-card
title: Electricity
entities:
  - sensor.meter_low
  - sensor.meter_high
return_entities:
  - sensor.meter_return
```

| Setting | What it does |
|---|---|
| `entities` | One to six sensors or switches of the same kind. Temperature and humidity can go together: each gets its own chart. In YAML you can also write `{entity: …, name: …, color: "#ff0000"}`. |
| `return_entities` | Meters for electricity that goes back to the grid. These bars go down. |
| `title` | Another title. |
| `layout` | `all` (standard): all charts below each other. `tabs`: one chart, with buttons. |
| `views` | Which charts, only in YAML. For example `[month, year]`. Choose from `day`, `week`, `month`, `year` and `compare`. |
| `default_view` | The first chart of the layout `tabs`. |
| `compare_by` | `month`, `quarter` or `year`. |
| `height` | Height of one chart in pixels. Standard is 220. |

## Good to know

- The card uses the data that Home Assistant already keeps. It needs no other database.
- **Month, Year and Compare** need long-term data. Home Assistant keeps that for sensors with a *state class*. The card says so when a sensor does not have one.
- **The last 7 days** of temperatures and other measurements need 7 days of history in Home Assistant. The standard is 10.
- **Switches** go back as far as the history of Home Assistant, normally 10 days.
- Old data of Domoticz is not imported.
- Not in this version: costs, heat maps, cumulative charts, dew point and other extra temperature charts, the wind rose and the brightness chart for lamps.

## Report a bug or ask for something

- **Something does not work, or a number is wrong:** [report a bug](https://github.com/tlpeter/history-charts-card/issues/new?template=bug_report.yml).
- **You miss a chart or a function:** [send a request](https://github.com/tlpeter/history-charts-card/issues/new?template=feature_request.yml).

You need a free GitHub account. English and Dutch are both fine. Everybody can read your report, so leave out names, addresses, tokens and links to your Home Assistant.

## About Domoticz

This card is not made by Domoticz. It shows the same types of charts, but all code is our own: nothing of Domoticz or Highcharts is in it.

MIT licence.
