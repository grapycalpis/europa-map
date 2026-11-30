# Chronicles of Europa · 歐陸時序

**An interactive historical atlas of Europe and the Mediterranean world, from 509 BCE to the present.**

- Drag the timeline to watch borders change.
- Click a city to see its names and rulers over time.
- Click a person to follow their travels.
- Click a battle to see each side's campaign routes.

Every person, battle, treaty, polity, place and concept mentioned in the text links to a "catch-up" (補課) card with a summary, prerequisites, causes, consequences and sources. The interface is Traditional Chinese (Taiwan) first, with English second.

> [!NOTE]
> This is an **unofficial derivative of [Jiangshan Atlas (江山時序)](https://github.com/DeanChensj/jiangshan-map)** (GPL-3.0). We borrow its map-engine approach, geometry encoding, topology and citation audits, performance budget and URL protocol. Borrowed files keep the original copyright notice and are marked as modified (see [docs/reference-analysis.md](docs/reference-analysis.md)).

> [!IMPORTANT]
> Historical borders are **schematic approximations, not surveyed boundaries**.

## Deep links

| URL | What it opens |
|---|---|
| `?year=1815&place=vienna` | Vienna in 1815 |
| `?event=battle-of-waterloo` | Battle of Waterloo, with its catch-up block and routes |
| `?person=napoleon` | Napoleon's travels |
| `?entity=feudalism` | Glossary entry: feudalism |
| `?lang=en` | English interface |

The full spec is in [docs/url-protocol.md](docs/url-protocol.md).

## Development

```bash
npm ci && npx playwright install chromium
npm run build && npm run serve   # http://localhost:8787/europa-map/
npm run ci                       # full CI
```

Requires Node 26 or later. Terrain processing also needs [uv](https://docs.astral.sh/uv/).

## Licence

- **Code and project-curated data**: [GPL-3.0](LICENSE).
- **Data sources**: each one, with its licence, is listed in [data/SOURCES.md](data/SOURCES.md).

Found an error? Please [file a correction](https://github.com/grapycalpis/europa-map/issues/new?template=data-error.yml), ideally with a source.
