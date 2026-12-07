# Player property: shops, laundering, warehouses and factories

**Status: design.** Nothing here is built. It grows the existing flat rental and player storefronts (see [systems-economy.md](../systems-economy.md)) into one property system, not a second one beside them.

## What it's for

Players own a piece of the city and run it. A shop earns while you're away, washes the money crime pays you, and is a target for whoever runs the street. Commercial and industrial come first; more residential options follow.

## What already exists

- Flats rent on a 7-game-day cycle, priced by `flags.rent_cost` and billed on `environment.dayRollover`.
- The [storefront plugin](../../plugins/storefront/README.md) already does a lot of the shop side: `buyshop` on instalments (`flags.shop_price`, `shop_term`, `shop_upkeep`), repossession after two misses, `renameshop` (the name lives on the deed), `stock`/`wares`/`buyware` (players buy from player shelves, and commerce's `buy` reaches it), the till and its vault, shutters, shoplifting, `hire clerk|guard` (a `storefront_staff` row, never an `npcs` row), a 5-minute footfall tick that sells to passing NPCs capped at 1.8x value, and `buyorder`/`supply`. This proposal extends that plugin; it doesn't replace it.
- Claimable today: three units (`is_storefront`): Unit 9 Marrow Street, Unit 3 Kessler Street, Unit 7 Voss Avenue. Unit 4 is stored. No warehouse, factory or yard can be owned; the two warehouses (Shelf Life, The Stores) are authored businesses, and there are three vacant plots (906,908; 918,906; 921,911).
- `place` puts furniture in a flat, corp HQ or owned storefront, up to 12 pieces; `property.released` returns them.
- Zone stains, the shop alarm, hololocks, SPECTER, jail confiscation, unrest per 12x12 cell, corps, power zones, trucking, multi-tile buildings.

Everything below hangs off these.

## The common base

### Lease or deed

- **Lease** is what exists now: a weekly rent.
- **Deed** is new: a large one-off price, then weekly **rates** (property tax) through the same billing. Three missed cycles and the city seizes the property and auctions it. Rates and the sales tax are the city's credit sink.
- Only buildings marked `flags.for_sale` can be bought, so the city keeps its own authored shops.
- Property survives death and clone respawn. It's the long-term goal of a character.

### One table

A `property` table (owner, zone, kind, tenure, tier, condition, licences, name) holds it. No columns on `players`. The kind comes from the building type of the zone.

### Names

Players name their own property freely. The house naming rules (a pun then the trade, one building one name) apply to authored content only. A player name gets only practical limits:

- a length and character set the sign faces can draw;
- a slur filter, and a staff `sysop` rename, because names show on signs, the map and broadcasts;
- the sign shrinks or wraps the name to fit, never rewrites it;
- a second sign shows the same name.

## The four numbers

Every establishment carries four numbers. Every upgrade, adornment and threat moves one of them.

| Number | Moved by | Does |
|---|---|---|
| **Tier** (1 to 5) | Big upgrades | Capacity, shelves, laundering ceiling, staff slots, appeal ceiling |
| **Appeal** | Adornments, condition, cleanliness, staff | Shopper mood: chance to buy and price accepted |
| **Footfall** | District, street grade, signage, advertising, reviews | How many shoppers come by |
| **Heat** | Laundering, contraband, refusing protection | Raid, audit and racket risk |

Daily sales = footfall x buy chance (from appeal) x accepted price, run once per property on `dayRollover`. No per-tick query; the numbers live in RAM and flush in one batch.

## Commercial

### Shopfronts

- **Shelves.** The owner stocks shelves and sets prices per shelf (markup, discounts, stock held back for a corp). NPC shoppers buy while the owner is offline.
- **Footfall by place.** District and street grade set the crowd: the slums buy cheap, Halcyon pays a premium.
- **Staff.** An NPC clerk on a wage. A cheap one steals; a good one costs more. Relationships remember how you treat them.
- **Licences.** Drugs, weapons and medicine need a city trade licence. Selling without one is cheaper and draws raids.
- **Offline selling** without staff goes through a vending machine or honesty box, which can be robbed.

### Players shopping there

- The same `buy` and `list` verbs as an NPC vendor. The commerce panel reads the player shelf.
- Money goes to the owner, less a small city sales tax.
- Appeal works on players too: a well-kept shop gives a small discount or mood buff.
- Players can review a shop once each; the rating feeds footfall.

### Money laundering

The reason to own a business.

- **Hot money.** Credits from crime (drug sales, fences, bounties) arrive hot. Above a small limit, hot money can't be spent at legitimate vendors or banked. Open question: a second balance, or a taint score on ordinary credits.
- **Washing.** A business absorbs hot money up to its plausible turnover a week (district x trade x tier x condition). A slum laundromat washes a little safely; a casino or car dealer washes a lot and draws attention.
- **Suspicion.** Washing past what the turnover explains raises heat. High heat brings an audit: an inspector NPC visits, and you bribe, show forged books (a skill check), or pay a fine and lose stock to confiscation. Coldwater Financial and the corps influence levers tie in here.
- **Cash trades are the classic fronts:** chippies, laundromats, arcades, car washes, car parks.
- **Shell companies** come later, through corps.

### Smaller commercial

- **Pitches:** rent a wall slot for an ATM or vending machine and take a cut.
- **Billboards:** rent ad space to players or factions; KSAB takes a cut.

## Industrial

### Warehouses

- **Bulk storage.** A container zone sized by area, not the 12-piece limit.
- **Logistics.** Haul contracts start or end at your warehouse, and you can hire other players' trucks for the void highway.
- **Arbitrage.** Buy low, store, sell high. Needs vendor prices that move.
- **Contraband stash.** A hidden room, like the Cachet's false wall, that a raid has to find. The Reach's smuggling runs through here.
- **Security tiers:** locks, alarms, guards.

### Factories (later)

- A crafting station that runs itself: a recipe plus input stock gives output per game day, capped by power and workers.
- One line per type to start: a press (ammo), a chem works (the drug lab at scale, a big laundering and heat engine), a fabricator (parts), a cannery (fish and cooking).
- **Pollution** raises unrest in the cell and draws Wildblood or Long Watch attention.

## Upgrades

### Tiers

Each tier costs a large sum and takes a few game days to build, trading at reduced capacity under scaffolding meanwhile.

- **Shops:** kiosk, shop, store, emporium, flagship. More shelves and floor, a back room (stock or a stash), a second storey, a higher laundering ceiling.
- **Warehouses:** lock-up, depot, distribution centre. More storage, loading bays, a truck dock, contract slots.
- **Factories:** workshop, plant. More lines, more power, more pollution.
- **Onto the next tile** at the top tiers, through the multi-tile building work. Only where the neighbouring plot is vacant or for sale.

Rooms fit the model, so each kind needs an authored GLASS model and rooms per visual step. Keep it to three visual steps per kind; tiers map onto them.

### Adornments

Pieces placed with `place` carry an **appeal value** in a shop:

- **Comfort:** heating, seating, music (a SIREN loop in the room), lighting.
- **Display:** lit shelves, mannequins, a window display (`panes`), a neon sign.
- **Cleanliness:** stains lower appeal. Hire a cleaner or clean it yourself.
- **Fit:** pieces that suit the trade count more; mismatched ones count little or nothing.
- **Ceiling:** appeal is capped by tier, so the small spends lead to the big one.

Districts weight these differently: the slums want cheap and warm, Halcyon wants display and clean.

### Condition

Property wears. Unpaid upkeep shows as stains, dead lights and squatters, and lowers appeal and rent.

## Protection rackets

### NPC crews

- A crew sends a collector to establishments in its cell, as an unrest event. Pay a weekly share of turnover, or refuse.
- **Refusal escalates:** graffiti (appeal falls), broken windows (condition falls), robbery or arson (stock or tier progress lost), a beating if you're in.
- **Paying protects:** the crew keeps others off you. It counts as standing with that faction, and the other side notices.

### Player rackets

- A player or corp claims turf (cells) and makes demands with a `racket` verb. The shop pays or doesn't; the claimer sends people to vandalise.
- Whoever holds the cell takes a cut of money washed there.

### Defence

- Hire guards (NPCs on a wage).
- Alarms and locks (shop alarm, hololock).
- Pay a rival faction.
- Report it to the precinct: works only with low police heat, and angers the crew.
- Fight the collector, with the consequences that follow.

## Residential (later)

- **Buy your flat** on a deed.
- **Landlording:** buy units and let them to players or NPCs. NPCs share the housing pool, so an NPC tenant pays and complains.
- **Safehouses:** an unlisted flat that doesn't carry your name and hides you from the wanted system's trail home.
- **The ladder:** tent, flat, house, penthouse, berth.

## Order to build

Deeds, naming, shelves, player buying, staff and offline sales are already built for storefronts, so the work is six phases.

| Phase | What | Mostly |
|---|---|---|
| 0 | More units: mark 10 to 20 existing shops and vacant plots `is_storefront`, spread across districts so footfall has something to vary over | Content |
| 1 | Appeal, heat and tier on the deed; footfall weighted by district, street grade and appeal; adornment appeal from placed pieces; condition | Code |
| 2 | Hot money and laundering through the till, suspicion and audits; trade licences | Code |
| 3 | NPC protection rackets as an unrest event, escalation, defences | Code |
| 4 | Tier upgrades with build time; models and rooms per visual step | Art, the big one |
| 5 | Warehouses as property: bulk storage, trucking contracts, the stash | Code and content |
| 6 | Factories, player rackets, tile expansion, landlording, safehouses | Each its own doc |

The common `property` table can wait: until warehouses (phase 5) the `storefronts` deed carries the new numbers.

## Open questions

- Hot money: a second balance or a taint score?
- Vendor prices that move: needed before arbitrage means anything.
- How many properties one player may hold.
- Whether corps own property directly, or only through a member.
