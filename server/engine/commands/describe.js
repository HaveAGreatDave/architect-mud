import { query } from "../../models/db.js";
import {
	getZone,
	getZoneEnemies,
	getZoneNpcs,
	getZoneCorpses,
	getZonePlayers,
	doorOnLink as linkDoor,
	frontDoorOf,
	isEnterableFacade,
	facadeStreetTile,
	getZoneFurniture,
	propsOf,
	resolveLanding, tileSurroundings, roomDisplayName } from "../world.js";
import { shutStatus } from "../movement-gates.js";
import { OPPOSITE } from "../directions.js";
import {
	getZoneVisibility,
	getWindowsForZone,
	getWeatherDescription,
	shiftVisibility,
} from "../environment.js";
import { acuitySync } from "../senses.js";
import { isHiddenFrom } from "../stealth.js";
import { getCustodianOutcastResponse, mutationSeesInDark } from "../mutations.js";
import { allExits, primaryExits } from "../exits.js";
import { districtFor } from "../districts.js";
import {
	describeApartmentStatus,
	describeRentStatus,
	describeDoorForcefield,
	doorGuardsOnlyUnownedApartment,
	playerControlsDoorApartment,
} from "../apartments.js";
import { fireHook, gatherHook } from "../plugins.js";
import { isStackable } from "../tags.js";
import { getZoneRadiation, isSanctuary } from "../zone-tags.js";
import { zoneDanger } from "../danger.js";
import { furnitureVerbs } from "../furnitureActions.js";
import { titleCaseName, escAttr } from "../text.js";
import { getLockTagPublic, checkLockAuth } from "./doors.js";
import { getItem } from "../items-cache.js";
import { getPhantomsInZone, applyTransforms, applyNpcTransforms, applyPlayerTransforms, getRoomTransform, getRoomTransformName, getWeatherWarp } from "../phantoms.js";
import { bodyTell } from "../dreamscape.js";
import { signalLamp, junctionOffset, isJunction, LAMP_WORD } from "../../../client/shared/traffic.js";
// The geese, on exactly the same footing as the signals above: one answer, two surfaces.
import { flockAt, flockState, gooseHabitat, birdDaylight, speciesAt, placeOf, habitatState, skeinForm, perchedNow, FORM_WORDS, SPECIES, doyOf, weatherTell } from "../../../client/shared/birds.js";
import { getZonePowerStatus, getGameHour, getGameDate, getEnvironmentState, getBirdClock, getForecast } from "../environment.js";
import { skyTrafficNear } from "../../../client/shared/sky-traffic.js";
import { SKY_LANES } from "../../../client/shared/sky-lanes.js";
import { mobStatusLabels } from "../effects.js";
import { sectionFurniture } from "../classify.js";
import { loggedPanelsSync } from "../presentation.js";
import { isVendorClosed } from "../ai-behaviour.js";
import { parkedLine } from "../vehicle-access.js";

// Emits a `data-lock` attribute the client dpad reads to colour the direction:
// "owned" (the player controls this lock), "locked" (engaged, not theirs), or
// nothing (no lock / lock disengaged). Priority: owned > locked.
async function doorLockAttr(door, player) {
	const lockTag = getLockTagPublic(door);
	if (!lockTag) return "";
	// ⚠ The exemptions below are the MOVE GATE's, restated (movement.js,
	// 'engine:door-lock'). This used to read door.lock_state directly, which made it
	// a second lock law, and it disagreed with the first: an unrented Solenne unit
	// drew green on the minimap, red here, and then opened when you walked into it.
	// A direction the dpad reddens must be a direction that actually stops you.
	if (doorGuardsOnlyUnownedApartment(door)) return ""; // unrented unit — vestigial
	// Orange before red, and asked the way the MAP asks it (playerControlsDoorApartment),
	// so a door of your own reads the same on both surfaces. checkLockAuth stays as the
	// second question because it also covers a borrowed credential, which ownership does not.
	if (playerControlsDoorApartment(player, door)) return ' data-lock="owned"';
	if (player && (await checkLockAuth(lockTag, door, player))) return ' data-lock="owned"';
	if (door.lock_state === "locked") return ' data-lock="locked"';
	return "";
}

// ── A WAY IN THAT IS SHUT WITH NO DOOR TO SAY SO ─────────────────────────────
// Shop hours (and any future law like them) shut a destination through a move gate,
// which only answers at the moment of the step. Most shop fronts have no `doors`
// row at all, so `doorSuffix` has nothing to read and the exit listed itself as an
// ordinary way in — the same failure the paragraph below describes for real doors,
// arriving by a different route.
//
// The seam (`registerShutProvider`, movement-gates.js) is asked about the FINAL
// destination, resolved the way the gate chain resolves it: a facade forwards into
// its interior entry zone, which is the zone whose hours are being kept.
//
// It wears the same two marks a shut door wears — the `(closed)` tag and the
// `data-lock="locked"` the dpad colours red — because the player is being told one
// thing, "you can't go that way right now", and which law holds the door is not
// their problem. The WORD is the provider's; the reason stays with the gate, which
// has a whole sentence to spend on it.
function shutTag(targetId, player) {
	if (!targetId) return null;
	const st = shutStatus(player, getZone(resolveLanding(targetId)));
	return st ? { lockAttr: ' data-lock="locked"', suffix: ` <span class="door-state">(${st.label})</span>` } : null;
}

// The door on a link, resolved the way MOVEMENT resolves it — near side, far side, or
// (when the link leads to a building) the front door on the facade↔interior seam one
// hop further in. Room descriptions used to check only the near side, so 58 closed
// doors — 34 of them locked — read as ordinary open exits in `look` and then stopped
// you on the step. A hallway of locked apartment doors described itself as four empty
// doorways. If it blocks the move it belongs in the description.
function doorOnLink(fromId, direction, targetId) {
	// The link itself resolves in world.js (one implementation, §6.3). The extra
	// hop is a DESCRIPTION rule and stays here: a building's front door sits on the
	// facade↔interior seam, one step further in than the link you're looking along,
	// and you can see it from the street.
	return (
		linkDoor(fromId, direction, targetId) ||
		(targetId ? frontDoorOf(getZone(targetId)) : null)
	);
}

// A shut door on a link whose destination is worth naming — a building, or a room in
// the building you're standing in. Unlike the plain-exit case (which replaces the
// destination with the door, because you can't read past a door you haven't opened),
// the name stays: you can see which building it is from the street, you just can't
// walk in. The suffix is the clickable part that opens it.
async function doorSuffix(fromId, direction, targetId, player) {
	const door = doorOnLink(fromId, direction, targetId);
	if (!door || door.is_open || door.hp <= 0) return shutTag(targetId, player)?.suffix || "";
	const lockAttr = await doorLockAttr(door, player);
	const doorName = door.name || "Door";
	const state = door.lock_state === "locked" ? "locked" : "closed";
	return ` <span class="action-link door-link" data-action="open" data-target="door ${direction}"${lockAttr} title="Open ${doorName}">(${state})</span>${describeDoorForcefield(door)}`;
}

const turretCooldowns = new Map();

const VOID_TELEPORT_MESSAGES = [
	`The floor, the walls, the air itself: all of it just isn't there anymore. You fall through something that isn't falling, for a length of time that isn't time. Then the world reasserts itself around you, all at once.`,
	`Wherever you just were stops existing mid-step. There's a gap (not dark, not light, just absence) and then solid ground again, like it never happened.`,
	`Reality hiccups. For a moment there's nothing under you, nothing around you, nothing anywhere at all. Then you're standing somewhere else, and your legs remember how to hold you up.`,
];
export function describeVoidTeleport() {
	const msg =
		VOID_TELEPORT_MESSAGES[
			Math.floor(Math.random() * VOID_TELEPORT_MESSAGES.length)
		];
	return `\n<span class="zone-name">— VOID —</span>\n${msg}`;
}

export function isInteriorZone(z) {
	return !!(
		z?.flags?.is_interior ||
		z?.flags?.is_apartment ||
		z?.flags?.is_building
	);
}

function getConnectedDestinations(zone) {
	const currentIsInterior = isInteriorZone(zone);
	const buildings = [],
		rooms = [],
		plain = [];
	// A zone can hide its exits from the room description entirely (flags.hide_exits):
	// the graph still connects — movement, NPC pathfinding, and the minimap read the
	// real exits directly — only this player-facing list (and name-based `go <exit>`
	// nav, which reuses it) is suppressed. The elevator car opts in, since its floor
	// panel IS the exit UI.
	if (zone?.flags?.hide_exits) return { buildings, rooms, plain };
	for (const { dir: direction, target: targetId } of allExits(zone)) {
		const targetZone = getZone(targetId);
		// A tile a body cannot enter is not a way out, so it is not listed as one.
		// The edge is still real and the minimap still draws it — this is the
		// player-facing list only, the same half `hide_exits` suppresses. Without
		// this, painting a cliff funnel produces a room that offers you four
		// directions and refuses three of them, which reads as a bug rather than
		// as terrain. (The refusal itself is engine:impassable-terrain in
		// movement.js; this is the same law told before you walk into it.)
		if (targetZone && !propsOf(targetZone.id).passable) continue;
		// Leaving a building: an interior exit onto an enterable facade actually
		// spills you straight onto the street behind it in one move (see
		// resolveFacadeTransit). Show it as an exit onto that street — labeled
		// with the street's name — not as the building you're standing in. Keep
		// targetId pointing at the real adjacent facade so `go <street name>`
		// still resolves to a valid move. Falls through if no street resolves.
		if (currentIsInterior && targetZone && isEnterableFacade(targetZone)) {
			const streetId = facadeStreetTile(targetZone);
			const street = streetId ? getZone(streetId) : null;
			if (street) {
				plain.push({ direction, targetId, name: street.name });
				continue;
			}
		}
		// Already inside a structure and stepping to another interior zone of it
		// (e.g. moving between rooms of the Echelon, whose cells are each flagged
		// is_building with the same building_name): show the room's own name, not
		// the shared building name. Must win over the is_building branch below.
		if (currentIsInterior && targetZone && isInteriorZone(targetZone)) {
			rooms.push({ direction, targetId, name: targetZone.name });
		} else if (targetZone?.flags?.is_building) {
			buildings.push({
				direction,
				targetId,
				name: targetZone.flags.building_name || targetZone.name,
				type: targetZone.flags.building_type || null,
			});
		} else {
			plain.push({ direction, targetId, name: targetZone?.name || null });
		}
	}
	return { buildings, rooms, plain };
}

// Inline "[Direction] Name" link — Name is the clickable piece, click goes that way.
// `data-target` stays the raw direction (the client dpad highlight reads it); when
// the destination has a name we also emit `data-dest`, and the client clicks with
// `go <name>` so SIFT lands on that specific exit even when several share a
// direction. Unnamed exits fall back to `go <direction>`.
function destLink(direction, name, cls, extraAttr = "") {
	const dirLabel = direction.charAt(0).toUpperCase() + direction.slice(1);
	const label = name || dirLabel;
	const destAttr = name ? ` data-dest="${String(name).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"` : '';
	const title = name ? `Go to ${name}` : `Go ${direction}`;
	return `<span class="dir-tag">[${dirLabel}]</span> <span class="action-link ${cls}" data-action="go" data-target="${direction}"${destAttr}${extraAttr} title="${title.replace(/"/g, '&quot;')}">${label}</span>`;
}

const COUNT_WORDS = ["", "", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
function countWord(n) {
	return COUNT_WORDS[n] || String(n);
}
// First full sentence of a description — the standalone "placement" line woven
// into the room; the rest of the text stays for `examine`. Reuses the sentence
// regex idiom the light-truncation code below uses.
function firstSentence(text) {
	const t = String(text || "").trim();
	return (t.match(/[^.!?]+[.!?]+(\s|$)/)?.[0] || t).trim();
}
function pluralName(name) {
	if (/s$/i.test(name)) return name;
	// "lockbox" -> "lockboxes", not "lockboxs"; "gantry" -> "gantries".
	if (/(x|z|ch|sh)$/i.test(name)) return `${name}es`;
	if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`;
	return `${name}s`;
}

// Grouping of last resort. Exact-name grouping almost never fires on authored
// content — nobody places four rows called "bar stool", they write Dolan's
// lockbox, Keel's lockbox, Ma Cinder's lockbox — so a room can still print eight
// near-identical nouns. When enough pieces of one object_type share a head noun,
// they collapse to "eight Lockboxes". The floor is deliberately high: three slot
// machines with real names stay listed, because at three you can still read them.
const KIND_GROUP_MIN = 4;
function headNoun(name) {
	const w =
		String(name || "")
			.toLowerCase()
			.replace(/[^a-z0-9\s']/g, " ")
			.trim()
			.split(/\s+/)
			.pop() || "";
	return w.replace(/'s$/, "").replace(/s$/, "");
}
// Second pass over already-name-grouped entries. Order is preserved: a collapsed
// kind takes the slot of its first member, so the object_type clustering the
// caller sorted by still holds.
function collapseByKind(entries) {
	const buckets = new Map();
	const kindOf = (e) => `${e.f.object_type || "furniture"}|${headNoun(e.f.name)}`;
	for (const e of entries) {
		const k = kindOf(e);
		if (!buckets.has(k)) buckets.set(k, []);
		buckets.get(k).push(e);
	}
	const done = new Set();
	const out = [];
	for (const e of entries) {
		const k = kindOf(e);
		const bucket = buckets.get(k);
		const total = bucket.reduce((a, x) => a + x.qty, 0);
		// Needs both several distinct names AND enough total pieces to be worth
		// hiding — a single row that happens to be named plurally is not a crowd.
		if (bucket.length < 2 || total < KIND_GROUP_MIN) {
			out.push(e);
			continue;
		}
		if (done.has(k)) continue;
		done.add(k);
		out.push({
			f: bucket[0].f,
			qty: total,
			kind: headNoun(bucket[0].f.name),
			// Flattened across the bucket, so "eight Lockboxes" can list the eight DIFFERENT names it
			// stands in for. This is the case the expander is really for.
			members: bucket.flatMap((x) => x.members || [x.f]),
		});
	}
	return out;
}

// Cluster order for the plain Furniture list. Things you sit on and things you
// use lead; scenery and lights (which carry their own (on)/(off) tag and so read
// as a group anyway) trail. The type is never shown to the player — this is only
// a sort key, so an unknown object_type falls through to the tail rank.
const FURNITURE_SORT_ORDER = [
	"furniture",
	"container",
	"appliance",
	"terminal",
	"fixture",
	"sink",
	"shower",
	"toilet",
	"decoration",
	"light",
];
function furnitureSortRank(f) {
	const i = FURNITURE_SORT_ORDER.indexOf(f.object_type || "furniture");
	return i === -1 ? FURNITURE_SORT_ORDER.length : i;
}

// PRESENTATION TIERS. A densely furnished room used to print every piece as one
// more comma-separated noun, so a bar with eighteen rows read as an inventory
// manifest rather than a place. Three tiers instead:
//
//   LIVE     — prose sentences in the room body: something is happening here
//              (flags.woven, or a seat with somebody in it)
//   STANDING — the `Furniture:` line, grouped and counted: things you would use
//   SCENERY  — one closing clause on the room paragraph: merely present
//
// The tier is DERIVED, per viewer, from what a piece affords, so it can never
// take an affordance away — demotion is presentation only, and a scenery piece
// is still a full examine/SIFT target with its verbs on the smart bar. Because
// `furnitureVerbs` is viewer-aware (see visibleFor in specializedActions.js), a
// piece can legitimately be STANDING for the room's owner and SCENERY for a
// guest. `flags.notable` / `flags.mundane` are the author overrides for the
// cases the derivation gets wrong; unflagged content needs no authoring pass.

// Types that hold things, and so are never scenery even when they afford no
// verbs: `open`/`close` are STRUCTURAL in furnitureActions.js and never come
// back from `furnitureVerbs`, so without this floor an empty-verbed lootable
// chest would silently demote into the scenery clause and get skimmed past.
const HOLDS_THINGS = new Set([
	"container",
	"terminal",
	"appliance",
	"sink",
	"shower",
	"toilet",
]);

function isSceneryPiece(f, viewer) {
	if (f.flags?.mundane) return true;
	if (f.flags?.notable) return false;
	// Lights ALWAYS go to prose, whether or not they afford a verb — otherwise
	// half the fixtures in the world sit in the list and half in the sentence
	// depending on an invisible switchability detail. They don't lose their
	// state doing it: the scenery renderer gives lights their own clause and
	// says lit/dark in words, which is what the (on)/(off) tag was for. In the
	// DARK the caller suppresses scenery entirely, so lights stay in the list
	// where they're the only thing you can see and the only thing you want.
	if (f.object_type === "light") return true;
	if (furnitureVerbs(f, viewer).length) return false;
	if (f.flags?.container || HOLDS_THINGS.has(f.object_type)) return false;
	// An author who wrote more than one sentence about a thing was making a
	// point about it. Free proxy for flags.notable, which is what lets this ship
	// without anyone flagging a single existing row.
	const d = String(f.description || "").trim();
	return d === firstSentence(d);
}

// Lean is the only thing it affords, so it's described, not listed. The author
// overrides win as they do for scenery, and anything that holds things stays.
function isLeanOnlyPiece(f, viewer) {
	if (f.flags?.notable || f.object_type === "light") return false;
	if (f.flags?.container || HOLDS_THINGS.has(f.object_type)) return false;
	const verbs = furnitureVerbs(f, viewer);
	return verbs.length === 1 && verbs[0] === "lean" && !!String(f.description || "").trim();
}

// Identical pieces collapse into one counted entry. The key carries everything
// a render can SHOW — name, kind, and light state — so a lit lamp never merges
// with an unlit one and the (on)/(off) tag can't lie. Anything in `soloIds`
// refuses to group at all, which is how an occupied seat keeps its own line.
// Map iteration is insertion-ordered, so a pre-sorted input stays sorted.
function groupPieces(pieces, soloIds) {
	const groups = new Map();
	for (const f of pieces) {
		const key = soloIds?.has(f.id)
			? `#${f.id}`
			: `${(f.name || "").toLowerCase()}|${f.object_type || "furniture"}|${f.light_on ? 1 : 0}`;
		const g = groups.get(key);
		// `members` is what the pane's expander lists. A group has always known how MANY it stands
		// for and never WHICH, so a counted label could only ever click through to its first piece —
		// which is the whole of "clicking seven Dispensers examines one Dispenser".
		if (g) {
			g.qty++;
			g.members.push(f);
		} else groups.set(key, { f, qty: 1, members: [f] });
	}
	return [...groups.values()];
}

// Clicking a light FLIPS it instead of examining it. A light is the one piece of
// furniture whose state the room pane already prints — "the ceiling strips are
// dark" — so the click a player is actually reaching for is the switch, and
// examine stays a keystroke or a smart-bar tap away. The direction is baked into
// the target rather than sent as a toggle, so a click can never disagree with the
// state the pane was showing when it was clicked. A streetlight is city-grid
// controlled and refuses the verb (commands/world.js), so it never gets the
// affordance here either — it would be a link that only ever says no.
function lightClick(f, viewer) {
	if (f.object_type !== "light" || f.light_type === "streetlight") return null;
	if (!furnitureVerbs(f, viewer).includes("switch")) return null;
	const dir = f.light_on ? "off" : "on";
	return {
		action: "switch",
		target: `${dir} ${f.name}`,
		title: `Turn ${dir} ${f.name}`,
	};
}

// A piece can name the command its own click should send, in `flags.click_cmd`.
// This is how a machine that has a FACE — a card dispenser, a terminal — opens
// that face on click instead of dumping a block of cabinet art into the log:
// examine is the wrong verb for a thing you walk up to and press buttons on.
// Content-authored so the engine learns no plugin's flags; the verb still runs
// through the ordinary dispatcher and re-checks everything it always did.
function authoredClick(f) {
	const cmd = String(f.flags?.click_cmd || "").trim();
	if (!cmd) return null;
	return { action: "cmd", cmd, target: f.name, title: `Use ${f.name}` };
}

// data-cmd rides alongside for an authored click; main.js sends it verbatim.
function cmdAttr(click) {
	return click.cmd ? ` data-cmd="${escAttr(click.cmd)}"` : "";
}

// `data-piece` is the piece's BARE name, emitted whenever the click target isn't
// it (a light's target is "off desk lamp"). The smart bar builds every other verb
// for a piece by pasting it onto data-target, and would otherwise offer you
// `examine off desk lamp`.
function pieceAttr(f, click) {
	return click.action === "examine" ? "" : ` data-piece="${escAttr(f.name)}"`;
}

// The clickable wrapper every tier shares: examine on click (or the switch, for a
// light), the full affordance set in data-actions so the mobile smart bar can
// offer sit/switch/watch.
function furnitureSpan(f, viewer, body, cls) {
	const verbs = furnitureVerbs(f, viewer);
	const actionsAttr = verbs.length ? ` data-actions="${verbs.join(" ")}"` : "";
	const click = authoredClick(f) || lightClick(f, viewer) || {
		action: "examine",
		target: f.name,
		title: `Examine ${f.name}`,
	};
	return `<span class="action-link ${cls}" data-action="${click.action}"${cmdAttr(click)} data-target="${escAttr(click.target)}"${pieceAttr(f, click)}${actionsAttr} title="${escAttr(click.title)}">${body}</span>`;
}

// The sub-link an attached piece renders as, hanging off its parent's entry. Its
// click is the thing you'd actually want from it — `use` opens a media deck's own
// panel — falling back to examine for a satellite that affords nothing.
function attachedSpan(f, viewer) {
	const verbs = furnitureVerbs(f, viewer);
	const actionsAttr = verbs.length ? ` data-actions="${verbs.join(" ")}"` : "";
	const action = verbs.includes("use") ? "use" : "examine";
	const verb = action === "use" ? "Use" : "Examine";
	const name = String(f.name || "").replace(/^(?:a|an|the)\s+/i, "");
	return ` <span class="furniture-attach">↳</span> <span class="action-link furniture-link furniture-attached" data-ftype="${escAttr(f.object_type || "furniture")}" data-action="${action}" data-target="${escAttr(f.name)}"${actionsAttr} title="${verb} ${escAttr(f.name)}">${titleCaseName(name)}</span>`;
}

// Furniture flagged `flags.woven` is folded into the room prose (the PD-camera
// pattern generalized) instead of the plain Furniture list: its description's
// first sentence, kept clickable so examine/sit/etc. still work and the smart
// bar reads its verbs. Identical pieces collapse into one counted sentence so
// four chairs don't spawn four lines.
function weaveFurniture(pieces, viewer) {
	if (!pieces.length) return "";
	return groupPieces(pieces)
		.map(({ f, qty }) =>
			furnitureSpan(
				f,
				viewer,
				qty === 1
					? firstSentence(f.description)
					: `${countWord(qty)} ${pluralName(f.name)} are here.`,
				"furniture-link furniture-woven",
			),
		)
		.join(" ");
}

// Seats with somebody in them get a sentence rather than a list entry. Who is
// sitting where is the liveliest thing a furnished room can tell you, and it
// reads as noise when it's a parenthetical buried in a comma list of eighteen
// nouns. The free pieces of the same kind still count off in the list, so a bar
// says "The booth is taken (Ryn, Marla)" above "one Booth".
function weaveOccupied(entries, viewer) {
	if (!entries.length) return "";
	return entries
		.map(({ f, occ, seated }) => {
			const raw = (f.name || "").toLowerCase();
			// Names are authored freely: some already carry their article ("the
			// embassy lounge bar"), some are plural ("cracked vinyl stools"). Both
			// have to be handled or you get "The the embassy lounge bar is taken".
			const bare = raw.replace(/^the\s+/, "");
			const subject = furnitureSpan(
				f,
				viewer,
				`The ${bare}`,
				"furniture-link furniture-woven",
			);
			// Sitting on it yourself is worth saying directly — "The stools is taken
			// (you)" is a strange way to tell somebody where they are. Only for a
			// SEAT, though: a machine you have running is taken BY you without you
			// being on it, and "You're on the number two washer" is a lie.
			if (seated !== false && occ.length === 1 && occ[0] === "you")
				return `You're on ${furnitureSpan(f, viewer, `the ${bare}`, "furniture-link furniture-woven")}.`;
			const verb = /s$/i.test(bare) ? "are" : "is";
			return `${subject} ${verb} taken <span class="text-dim">(${occ.join(", ")})</span>.`;
		})
		.join(" ");
}

// Closing clause for the scenery sentence. Picked by zone id, never at random:
// a closer that rerolls on every look makes a room feel unstable, one that
// varies across rooms makes the world feel written.
// [plural, singular] — a one-row scenery list is common ("a recessed ceiling
// wash rounds out the room"), so every closer carries both conjugations rather
// than assuming the list has more than one thing in it.
const SCENERY_CLOSERS = [
	["round out the room", "rounds out the room"],
	["complete the place", "completes the place"],
	["fill out the corners", "fills out the corners"],
	["make up the rest of it", "makes up the rest of it"],
	["finish the room off", "finishes the room off"],
];
function sceneryCloser(zoneId) {
	const s = String(zoneId);
	let h = 0;
	for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
	return SCENERY_CLOSERS[h % SCENERY_CLOSERS.length];
}
function oxfordJoin(parts) {
	if (parts.length <= 1) return parts[0] || "";
	return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

// The SCENERY tier: one sentence, names only, each noun phrase individually
// clickable. Styled `furniture-woven` — body text that reveals a dotted
// underline on hover — so the paragraph reads as prose and the bright orange
// `Furniture:` line keeps its meaning as "things worth your attention".
// It opens the woven paragraph above the room prose (every noun in it clicks),
// and is never concatenated onto zone.description: a dim room slices that
// string by sentence, and the ferns must not survive at the real description's
// expense.
function sceneryProse(pieces, viewer, zoneId) {
	if (!pieces.length) return "";
	// Lights get their own clause: "(on)"/"(off)" is the one bit of furniture
	// state a room can't afford to drop, so it's said in words instead. Lit and
	// unlit are separated so each clause conjugates cleanly and a dark fixture
	// reads as the job it is.
	const lights = pieces.filter((f) => f.object_type === "light");
	const rest = pieces.filter((f) => f.object_type !== "light");
	const out = [];
	if (rest.length) {
		const parts = phrasesFor(rest, viewer);
		const plural = parts.length > 1 || parts[0].plural;
		out.push(
			`${oxfordJoin(parts.map((p) => p.html))} ${sceneryCloser(zoneId)[plural ? 0 : 1]}.`,
		);
	}
	for (const [lit, verbs] of [
		[true, ["are lit", "is lit"]],
		[false, ["are dark", "is dark"]],
	]) {
		const set = lights.filter((f) => !!f.light_on === lit);
		if (!set.length) continue;
		const parts = phrasesFor(set, viewer);
		const plural = parts.length > 1 || parts[0].plural;
		out.push(
			`${oxfordJoin(parts.map((p) => p.html))} ${verbs[plural ? 0 : 1]}.`,
		);
	}
	// Capitalize each sentence's opening word, which lives INSIDE the first
	// clickable span — so this has to reach past the tag to the first character
	// of body text.
	return out
		.map((s) => s.replace(/>([a-z])/, (_m, c) => `>${c.toUpperCase()}`))
		.join(" ");
}

// Counted, article-correct noun phrases for a set of furniture. A single row can
// still be grammatically plural — plenty of furniture is authored with a plural
// name ("overhead floods", "fluorescent strips") — and such a row takes no
// article and conjugates plural, or you get "An overhead floods complete the
// place." Returns the number alongside so the caller can pick its verb.
function phrasesFor(pieces, viewer) {
	return groupPieces(pieces).map(({ f, qty }) => {
		const n = (f.name || "").toLowerCase();
		const namePlural = /s$/i.test(n);
		const body =
			qty > 1
				? `${countWord(qty).toLowerCase()} ${pluralName(n)}`
				: namePlural || /^the /.test(n)
					? n
					: `${/^[aeiou]/i.test(n) ? "an" : "a"} ${n}`;
		return {
			html: furnitureSpan(f, viewer, body, "furniture-link furniture-woven"),
			plural: qty > 1 || namePlural,
		};
	});
}

// A fridge and its drop-freezer box are one appliance wearing two furniture rows
// (linked both ways by flags.paired_container). Opening either already opens both
// in the same container panel — see buildContainerView in commands/inventory.js —
// so listing both in the room is redundant clutter. Returns the ids of the
// sub-boxes to hide: the SMALLER `container` capacity of each mutually-paired
// couple, which is always the compartment set into the main body. Requires the
// partner to be present and to point back, so a pair split across rooms, or a
// dangling id, leaves both halves listed rather than silently vanishing one.
function subBoxIds(pieces) {
	const byId = new Map(pieces.map((f) => [f.id, f]));
	const hidden = new Set();
	for (const f of pieces) {
		// A COMPARTMENT is the same idea generalised past two: a shelf inside a
		// cabinet is its own container row, and the room should say "a wall
		// cabinet" once rather than naming every shelf in it. Opening the cabinet
		// reaches all of them (plugins/container draws them as tabs), so the
		// shelves are hidden here whether there are one or nine. Same safety rule
		// as the pair: the parent has to actually be in the room, or a dangling
		// id would vanish a container nobody could then get at.
		if (f.flags?.compartment_of && byId.has(f.flags.compartment_of)) {
			hidden.add(f.id);
			continue;
		}
		const partner = byId.get(f.flags?.paired_container);
		if (!partner || partner.flags?.paired_container !== f.id) continue;
		const mine = Number(f.flags?.container) || 0;
		const theirs = Number(partner.flags?.container) || 0;
		// Tie-break on id so equal-capacity halves still hide exactly one side.
		if (mine < theirs || (mine === theirs && f.id > partner.id)) hidden.add(f.id);
	}
	return hidden;
}

// ATTACHED PIECES. A Betamax deck sitting under a flatscreen is one appliance in
// the room's eye — a satellite of the set, not a second thing to scan past. It
// keeps its own furniture row (its own cassettes, its own panel); the room simply
// prints it hanging off the television it belongs to, and clicking it opens that
// panel directly rather than examining it.
//
// The link is DERIVED where it can't be ambiguous — a media deck in a room with
// exactly one broadcast receiver has only one set it could be under — and can be
// pinned with `flags.attached_to` (the parent's id) for a room with two. Same
// safety rule as the paired fridge: no parent present, or more than one candidate,
// means no attachment, and the deck lists itself as before rather than silently
// vanishing out of a room nobody could then reach it in.
//
// ABSORBED. A CONSUMER deck (`flags.mini_deck`) under a set the player can
// actually switch on isn't printed at all: the television's own display carries
// its transport (plugins/broadcast `tv_deck`), so a satellite row would be a
// second door onto one panel. Two things keep that from stranding anybody —
// `absorbDecks` is false at the log Display Mode rung, where no TV panel opens,
// and a STATION transmitter deck is never absorbed, because seeing one is the
// whole discovery path for `pirate`. Either way the deck falls back to the
// satellite row it always had.
function attachChildren(pieces, absorbDecks = false) {
	const byId = new Map(pieces.map((f) => [f.id, f]));
	const receivers = pieces.filter(
		(f) => f.flags?.tv && f.flags?.broadcast_receiver,
	);
	const map = new Map();
	const claimed = new Set();
	for (const f of pieces) {
		const isDeck = f.object_type === "media_deck" || !!f.flags?.media_deck;
		let parent = f.flags?.attached_to ? byId.get(f.flags.attached_to) : null;
		if (!parent && isDeck && receivers.length === 1) parent = receivers[0];
		if (!parent || parent.id === f.id) continue;
		claimed.add(f.id);
		if (isDeck && absorbDecks && f.flags?.mini_deck) continue;
		if (!map.has(parent.id)) map.set(parent.id, []);
		map.get(parent.id).push(f);
	}
	return { map, claimed };
}

// A concealment cabinet standing OPEN has nothing left to show: its face has
// pivoted away and the thing it was hiding is out in the room. Listing both reads
// as two pieces of furniture where the fiction has one, so the revealed piece
// TAKES THE CABINET'S PLACE — including its place in the list, so the room's
// furniture doesn't visibly reshuffle the moment a wall opens. The keypad rides
// along onto the revealed piece (plugins/concealment), which is how it gets shut
// again. A still-concealed piece never reaches here: `flags.concealed` filtered it
// out upstream, so the cabinet is only ever hidden while its secret is standing in
// plain sight.
function standIns(pieces) {
	const byId = new Map(pieces.map((f) => [f.id, f]));
	const hidden = new Set();
	const standsIn = new Map();
	for (const f of pieces) {
		const revealed = f.flags?.conceal_hides
			? byId.get(f.flags.conceal_hides)
			: null;
		if (!revealed || revealed.id === f.id) continue;
		hidden.add(f.id);
		standsIn.set(revealed.id, f);
	}
	return { hidden, standsIn };
}

const DIRECTION_PHRASE = {
	north: "to the north",
	south: "to the south",
	east: "to the east",
	west: "to the west",
	up: "above",
	down: "below",
	in: "nearby",
};

const BUILDING_FLAVOR_TEMPLATES = [
	(name, dirPhrase) => `The entrance to ${name} is ${dirPhrase}.`,
	(name, dirPhrase) => `${name} stands ${dirPhrase}.`,
	(name, dirPhrase) => `You can see ${name} ${dirPhrase}.`,
	(name, dirPhrase) => `${name} is ${dirPhrase}.`,
];

const BUILDING_TYPE_FLAVOR = {
	hotel: [
		(name, dirPhrase) =>
			`A faded hotel sign marks the entrance to ${name}, ${dirPhrase}.`,
		(name, dirPhrase) =>
			`${name}'s revolving door, somehow still turning, sits ${dirPhrase}.`,
		(name, dirPhrase) =>
			`You can hear faint bar chatter drifting from ${name}, ${dirPhrase}.`,
		(name, dirPhrase) =>
			`${name} stands ${dirPhrase}, lobby lights flickering but on.`,
	],
	apartment: [
		(name, dirPhrase) =>
			`A weathered apartment building, ${name}, stands ${dirPhrase}.`,
		(name, dirPhrase) =>
			`Laundry lines crisscross the windows of ${name}, ${dirPhrase}.`,
		(name, dirPhrase) =>
			`${name}'s entrance, propped permanently ajar, is ${dirPhrase}.`,
		(name, dirPhrase) =>
			`You spot mailboxes, most broken into, outside ${name}, ${dirPhrase}.`,
	],
	clinic: [
		(name, dirPhrase) =>
			`A faded red cross marks the entrance to ${name}, ${dirPhrase}.`,
		(name, dirPhrase) =>
			`${name} is ${dirPhrase}, a line already forming outside.`,
		(name, dirPhrase) =>
			`The smell of antiseptic reaches you from ${name}, ${dirPhrase}.`,
		(name, dirPhrase) =>
			`${name}'s windows are dark except for one lit room, ${dirPhrase}.`,
	],
	store: [
		(name, dirPhrase) =>
			`${name} occupies the corner ${dirPhrase}, hand-painted prices in the window.`,
		(name, dirPhrase) =>
			`A flickering OPEN sign hangs in the window of ${name}, ${dirPhrase}.`,
		(name, dirPhrase) =>
			`${name} is ${dirPhrase}, shelves visible through a cracked storefront.`,
		(name, dirPhrase) =>
			`You catch the smell of something fried from ${name}, ${dirPhrase}.`,
	],
	warehouse: [
		(name, dirPhrase) => `An old warehouse, ${name}, looms ${dirPhrase}.`,
		(name, dirPhrase) => `Corrugated walls mark ${name}, ${dirPhrase}.`,
		(name, dirPhrase) =>
			`${name}'s loading bay door is ${dirPhrase}, half-open.`,
		(name, dirPhrase) =>
			`${name} sits ${dirPhrase}, a rusted forklift abandoned out front.`,
	],
	powerplant: [
		(name, dirPhrase) =>
			`A low mechanical hum carries from ${name}, ${dirPhrase}.`,
		(name, dirPhrase) =>
			`${name}'s warning placards are visible even from here, ${dirPhrase}.`,
		(name, dirPhrase) =>
			`Heat shimmer rises off ${name}, ${dirPhrase}, despite the cold.`,
		(name, dirPhrase) =>
			`${name} squats ${dirPhrase}, still running, still humming, still here.`,
	],
};

function describeBuildingDiscovery(buildings) {
	if (!buildings.length) return "";
	const sentences = buildings.map((b) => {
		const dirPhrase =
			DIRECTION_PHRASE[b.direction] || `nearby to the ${b.direction}`;
		const bank =
			(b.type && BUILDING_TYPE_FLAVOR[b.type]) ||
			BUILDING_FLAVOR_TEMPLATES;
		const template = bank[Math.floor(Math.random() * bank.length)];
		return template(b.name, dirPhrase);
	});
	return " " + sentences.join(" ");
}

// dirFilter narrows the candidate set to exits leading a given way — the click
// path passes the direction it drew the link under, so a name shared by several
// exits ("Runway", "Runway", …) still resolves to the one you actually clicked.
export function resolveNamedDestination(zone, typedNameRaw, dirFilter) {
	const typed = (typedNameRaw || "").trim().toLowerCase();
	if (!typed) return { type: "none" };
	// Every named connected destination is resolvable — buildings, interior rooms,
	// and plain exits with a zone name (so clicking "[North] Meridian Ave", or a
	// specific one of several exits sharing a direction, lands there by name).
	const { buildings, rooms, plain } = getConnectedDestinations(zone);
	let candidates = [...buildings, ...rooms, ...plain.filter((p) => p.name)];
	if (dirFilter) {
		const narrowed = candidates.filter((c) => c.direction === dirFilter);
		if (narrowed.length) candidates = narrowed;
	}
	if (!candidates.length) return { type: "none" };

	const exact = candidates.filter((c) => c.name.toLowerCase() === typed);
	if (exact.length === 1) return { type: "unique", match: exact[0] };

	const partial = candidates.filter((c) =>
		c.name
			.toLowerCase()
			.split(/\s+/)
			.some((word) => word.startsWith(typed)),
	);
	if (partial.length === 1) return { type: "unique", match: partial[0] };
	if (partial.length > 1) return { type: "ambiguous", candidates: partial };
	return { type: "none" };
}

// Who is currently occupying a named piece of furniture — seated/lying players
// (posture + sittingOn), NPCs seated the same way (the AI's SIT node), and NPCs a
// plugin has parked on it (runtime onFurniture, e.g. a consort soaking in the
// jacuzzi). Rendered as a dim aside on the furniture line so a glance shows the
// jacuzzi/loungers are taken. A sleeping NPC is left to the "(sleeping)" tag on
// the people line, so their bed isn't listed twice.
function furnitureOccupants(fname, zonePlayers, npcs, viewer) {
	const names = [];
	for (const p of zonePlayers) {
		if ((p.posture === "sitting" || p.posture === "lying") && p.sittingOn === fname)
			names.push(viewer && p.id === viewer.id ? "you" : p.handle);
	}
	for (const n of npcs) {
		if (n.onFurniture === fname || (n.posture === "sitting" && n.sittingOn === fname)) names.push(n.name);
	}
	return names;
}

// The other kind of occupied: a piece that is IN USE without anybody sitting on
// it. A washing machine mid-cycle is claimed by whoever loaded it, and until this
// existed the only way a plugin could say so was to invent its own line in the
// room text, next to the one the engine already writes for seats.
//
// ⚠ Contributed occupancy is keyed by furniture ID, never by name, and that is
// the whole reason it can't reuse the seat path: seat occupancy resolves by NAME
// (`sittingOn` holds a string), so the loop below attributes it to the first row
// of each name and lets the rest group as free. Four washers with the same head
// noun are four separate machines and any of them can be the busy one, so a
// name-keyed answer would put somebody else's wash in the wrong drum.
//
// Contributors return `{ [furnitureId]: 'label' | ['label', …] }`. One gather per
// LOOK, not one per row — this runs on the room-describe path.
async function contributedOccupants(zone, viewer) {
	const byId = new Map();
	const parts = await gatherHook("zone.furnitureOccupants", zone, viewer);
	for (const part of parts) {
		if (!part || typeof part !== "object") continue;
		for (const [id, who] of Object.entries(part)) {
			const names = (Array.isArray(who) ? who : [who]).filter(Boolean).map(String);
			if (!names.length) continue;
			byId.set(id, [...(byId.get(id) || []), ...names]);
		}
	}
	return byId;
}

function _vaguePresence(npc) {
	const g = npc.flags?.gender;
	const GENERIC = [
		"a figure",
		"someone",
		"a shadowy presence",
		"a shape in the darkness",
	];
	const MALE = ["a man", "a figure", "someone"];
	const FEMALE = ["a woman", "a figure", "someone"];
	const pool = g === "male" ? MALE : g === "female" ? FEMALE : GENERIC;
	return pool[Math.floor(Math.random() * pool.length)];
}

// Per-light-level render gating for describeZone (pitch_dark has its own
// feel-your-way branch below and isn't in this table; clear is the neutral
// baseline with no entry). `dim`/`dark` reuse the original two-tier semantics;
// the new levels layer extra suppression on top:
//   gloomy — poor light like dim, but ground items drop out entirely.
//   murk   — near-black like dark, and even NPCs fade from view.
// `line` is [cssClass, text] for the italic light-level feedback line.
const LIGHT_GATE = {
	blazing: { line: ["light-blazing", "Harsh light blazes over everything, sharp and unforgiving."] },
	bright:  { line: ["light-bright", "The area is brightly lit. Every detail stands out."] },
	dim:     { dim: true, line: ["light-dim", "The light is poor here. Details are hard to make out."] },
	gloomy:  { dim: true, hideItems: true, line: ["light-gloomy", "Gloom hangs thick. You catch shapes and movement, but little detail."] },
	dark:    { dark: true, line: ["light-dark", "It's very dark. You can barely make out your surroundings."] },
	murk:    { dark: true, hideNpcs: true, line: ["light-murk", "It's nearly black. Only the vaguest shapes register."] },
};

// Compass bearing from a zone to its district landmark, off grid deltas. grid_y
// increases southward, so north is −dy. The minor axis is dropped when it's much
// smaller than the major, so a landmark nearly due north reads "north" not
// "northeast". Returns null when the two share a cell.
function skylineBearing(dx, dy) {
	const ns = dy < 0 ? "north" : dy > 0 ? "south" : "";
	const ew = dx > 0 ? "east" : dx < 0 ? "west" : "";
	if (!ns && !ew) return null;
	if (ns && ew) {
		const ax = Math.abs(dx), ay = Math.abs(dy);
		if (ax > ay * 2) return ew;
		if (ay > ax * 2) return ns;
		return ns + ew; // northeast / southwest / …
	}
	return ns || ew;
}

// `out` is an optional collector for values computed here that a caller would
// otherwise have to recompute: cmdMove ships out.vis in the move payload so the
// client's brightness filter doesn't need its own /environment/visibility fetch.
/**
 * The traffic signals over a junction, as a sentence.
 *
 * The windshield paints three lamps on a post at every junction it can see; this is the same
 * junction for somebody who is reading rather than looking. Both call `signalLamp` out of
 * client/shared/traffic.js, so the sentence and the picture can never disagree — a driver who
 * reads "green north-south" and then sees red would have been lied to by whichever copy drifted.
 *
 * ⚠ THE ICON IS NOT ENOUGH. The obvious implementation reads the tile's own `road_*` icon, and it
 * is what the first version of this did — but there is exactly ONE tile in the entire world with
 * an authored junction icon. Every other junction in Coldwater is auto-tiled from its neighbours,
 * so an icon-only test produces a feature that ships, passes, and is invisible forever.
 *
 * So the connectors are derived from the zone's own cardinal EXITS instead: a junction is a road
 * tile with three or more road neighbours. That is the engine's own graph rather than the
 * renderer's coordinate index (which belongs to the flight plugin and must not be imported here),
 * and it costs at most four O(1) Map lookups on a tile that is already known to be a road.
 *
 * The two derivations can in principle disagree — the renderer asks about adjacent COORDINATES and
 * this asks about connected EXITS — for a road tile that has no exit to a road neighbour. That
 * tile is a wall between two streets, and calling it a junction would be the wrong answer here
 * anyway.
 *
 * Returns '' for everything that is not a signalled junction.
 */
const SIGNAL_ROAD_DIRS = ["north", "east", "south", "west"];
const DIR_LETTER = { north: "n", east: "e", south: "s", west: "w" };
// Paved road only. A dirt track has no signals, which is also the renderer's rule (`ft:'dust'`).
const isPavedRoad = (z) =>
	!!z && (z.flags?.terrain === "road" || /^road_/.test(z.flags?.icon || ""));

function junctionSignalLine(zone) {
	if (!isPavedRoad(zone)) return "";
	const exits = primaryExits(zone);
	let rd = "";
	for (const dir of SIGNAL_ROAD_DIRS) {
		const target = exits[dir];
		if (target && isPavedRoad(getZone(target))) rd += DIR_LETTER[dir];
	}
	if (!isJunction(rd)) return "";
	// Dead when the tile has no grid power, on the same sim the room lights read. A blackout takes
	// the junctions with it. Deliberately dark rather than flashing: a flashing signal is a real
	// instruction to treat it as a stop, and nothing in this game enforces one.
	if (getZonePowerStatus(zone.id) !== "powered") {
		return `\n<span class="signal-row">The signals over the junction are dark.</span>`;
	}
	const off = junctionOffset(zone.grid_x ?? 0, zone.grid_y ?? 0);
	const now = Date.now();
	const ns = LAMP_WORD[signalLamp("n", now, off)];
	const ew = LAMP_WORD[signalLamp("e", now, off)];
	return `\n<span class="signal-row">The signals over the junction show ${ns} north-south, ${ew} east-west.</span>`;
}

/**
 * The geese on this tile, as a sentence.
 *
 * The windshield paints a flock working the grass; this is the same flock for somebody who is
 * reading rather than looking. Both call `flockAt`/`flockState` out of client/shared/birds.js, so
 * the sentence and the picture cannot disagree — a player who reads that a dozen geese are on the
 * lawn and then drives past an empty one has been lied to by whichever copy drifted. Exactly the
 * arrangement `junctionSignalLine` above is in, and for the same reason.
 *
 * ⚠ GRID 0,0 IS UNSET, NEVER A TILE. Interior zones carry `grid_x`/`grid_y` of 0, and `!= null`
 * passes for every one of them — so a lattice question asked without this check puts a flock of
 * geese inside somebody's flat, deterministically, for ever.
 *
 * ⚠ AND NOTHING IS EVER SAID ABOUT WHY THEY LOOK LIKE THAT. The extra wing gets mentioned the way
 * you would mention a limp. No line explains it, no line calls them mutants, and no line is
 * surprised — see docs/lore-wildblood.md on the difference that makes.
 */
const GOOSE_GROUND_LINES = [
	(n) => `${n === 1 ? "A goose is" : `${n} geese are`} working the grass, unhurried and entirely unafraid of you.`,
	(n) => `${n === 1 ? "A goose has" : `${n} geese have`} the run of the grass here. One of them watches you the whole way past.`,
	(n) => `${n === 1 ? "A goose picks" : `${n} geese pick`} over the turf. The big one drags a third wing it has never once opened.`,
	(n) => `${n === 1 ? "A goose stands" : `${n} geese stand`} about on the grass, patched and bald in places, in no hurry at all.`,
];
const GOOSE_WATER_LINES = [
	(n) => `${n === 1 ? "A goose sits" : `${n} geese sit`} out on the water, riding the slop.`,
	(n) => `${n === 1 ? "A goose rafts" : `${n} geese raft`} a little way out, turning slowly with the current.`,
];
// ⚠ THE SHAPE IS THE ONE THE WINDSCREEN IS DRAWING, not a word picked for flavour. The formation
// lives in birds.js with the rest of the cycle, so a reader standing in the field and a driver
// looking up at the same flock are told the same thing about it. A word chosen here would be one
// more place for the sentence and the picture to drift apart, which is what this module is for.
// ⚠ THE WORDS MOVED TO birds.js, beside the formations they name — see FORM_WORDS there. Kept as
// an alias because the name reads better at the call site and because it is what the ⚠ above the
// old table was really saying: the shape is the one the windscreen is drawing, so it is not this
// file's to choose.
const SKEIN_SHAPE = FORM_WORDS;
const GOOSE_AIR_LINES = [
	() => `Somewhere overhead the flock is up and turning, complaining about it the whole way.`,
	(n, shape) => `A skein of geese goes over in ${shape}, low enough to hear, and comes round again.`,
];

// ── THE GULLS ────────────────────────────────────────────────────────────────
// Bolder than the geese and worse company. The dock lines assume you are holding something.
const GULL_GROUND_LINES = [
	(n) => `${n === 1 ? "A gull works" : `${n} gulls work`} the edge of the quay, going through what the tide left.`,
	(n) => `${n === 1 ? "A gull has" : `${n} gulls have`} the bollards. They watch your hands, not your face.`,
	(n) => `${n === 1 ? "A gull picks" : `${n} gulls pick`} along the wall, unbothered, stepping over things you would rather not look at.`,
];
const GULL_WATER_LINES = [
	(n) => `${n === 1 ? "A gull rides" : `${n} gulls ride`} the swell out past the wall, going up and down with it.`,
	(n) => `${n === 1 ? "A gull sits" : `${n} gulls sit`} on the water, facing the wind, not doing much.`,
];
const GULL_AIR_LINES = [
	() => `Gulls are up over the water, going round and screaming about it.`,
	(n, shape) => `${n} gulls go over in ${shape}, low, loud, and gone.`,
];
// ⚠ THE ONE LINE THAT SAYS WHAT THE MECHANIC IS, without saying it. Gulls inland means the sea has
// got too rough to sit on, and a player who reads this twice and then looks at the sky has learnt
// to forecast the weather off a bird. Nothing anywhere explains the connection, and nothing should.
const GULL_PERCH_LINES = [
	(n) => `${n === 1 ? "A gull has" : `${n} gulls have`} the roofline above, facing into the weather, complaining about it.`,
	(n) => `${n === 1 ? "A gull stands" : `${n} gulls stand`} on the ridge up there, dead still except for the head.`,
];
const GULL_INLAND_LINES = [
	(n) => `${n === 1 ? "A gull is" : `${n} gulls are`} down in the street, this far from the water, which they only ever are when it is about to turn.`,
	(n) => `${n === 1 ? "A gull stands" : `${n} gulls stand`} about on the wet tarmac, facing the same way, waiting out whatever is coming in off the sea.`,
];

// ── THE PIGEONS ──────────────────────────────────────────────────────────────
// The only bird in the game that lives where the players do. They are never remarked on as
// unusual, because they are not.
const PIGEON_GROUND_LINES = [
	(n) => `${n === 1 ? "A pigeon works" : `${n} pigeons work`} the paving, walking that walk, in and out of your way without ever quite leaving it.`,
	(n) => `${n === 1 ? "A pigeon is" : `${n} pigeons are`} down on the flags going over the same square foot of nothing.`,
	(n) => `${n === 1 ? "A pigeon picks" : `${n} pigeons pick`} about underfoot. One is missing most of a foot and gets on with it regardless.`,
];
// ── AND UP ON THE BUILDING ───────────────────
// ⚠ THESE SAY WHAT IS BEING STOOD ON WITHOUT EVER SAYING WHICH BUILDING OR HOW FAR UP. Only the
// renderer knows that — it reads the captured mass and picks an actual setback — and a sentence
// naming a storey here would be a second answer to a question this file has no geometry to see.
const PIGEON_PERCH_LINES = [
	(n) => `${n === 1 ? "A pigeon sits" : `${n} pigeons sit`} along the ledge above, watching the street the way pigeons do, which is to say barely.`,
	(n) => `${n === 1 ? "A pigeon is" : `${n} pigeons are`} lined up on a cornice out of reach, shuffling sideways and settling again.`,
	(n) => `Up on the stonework ${n === 1 ? "a pigeon has" : `${n} pigeons have`} found somewhere out of the wind, and ${n === 1 ? "it is" : "they are"} not moving for anybody.`,
];
const PIGEON_AIR_LINES = [
	() => `Something puts the pigeons up in a clatter, and they go round once and come straight back down.`,
	(n) => `${n} pigeons come off the ground all at once, wings cracking, and start to circle.`,
];

// ── THE SONGBIRDS ────────────────────────────────────────────────────────────
// ⚠ THE ONLY BIRD HERE WHOSE LINES ARE MOSTLY ABOUT SOUND, because that is what the species is.
// You hear them across a park at first light and never once see one, so the prose says what you
// can hear rather than what is standing where.
// ⚠ A MURMURATION IS NOT COUNTED. Past a couple of hundred nobody under one could say how many birds
// are in it, and a roost can be twenty thousand strong, so a raw number reads as the game showing its
// working. A party of forty is countable and keeps its number.
const CROWD = [[10000, "tens of thousands"], [1000, "thousands"], [200, "hundreds"]];
const crowd = (n) => { for (const [k, w] of CROWD) if (n >= k) return w; return null; };
const cap = (w) => w[0].toUpperCase() + w.slice(1);
// "Thousands" or "40", for "… of them"; and "Thousands of" or "40", before a noun.
const crowdN = (n, lower) => { const w = crowd(n); return w ? (lower ? w : cap(w)) : String(n); };
const crowdOf = (n, lower) => { const w = crowd(n); return w ? `${lower ? w : cap(w)} of` : String(n); };
const SONG_GROUND_LINES = [
	(n) => `${n === 1 ? "A small bird works" : crowd(n) ? `${crowdN(n)} of them work` : `A loose ${n} of them work`} the grass in short runs, stopping dead between each one.`,
	(n) => `${n === 1 ? "A starling picks" : `${crowdOf(n)} starlings pick`} over the turf, oil-slick green where the light catches them.`,
	(n) => `${n === 1 ? "A small speckled bird" : `${crowdOf(n)} small speckled birds`} go over the ground in that stabbing walk, finding things.`,
];
const SONG_AIR_LINES = [
	(n) => `${crowdN(n)} of them are up over the trees, turning together and coming apart again.`,
	() => `A cloud of small birds goes over, folds in on itself, and is somewhere else.`,
];
// The dawn half. Keyed on the hour rather than on the flock's state, because at first light the
// point is that you cannot see them at all.
const SONG_PERCH_LINES = [
	(n) => `${crowdOf(n)} small birds are strung along a gutter overhead, all facing the same way.`,
	(n) => `A parapet above you has ${crowdOf(n, true)} starlings on it, close together, going off like a shortwave set.`,
	(n) => `${crowdN(n)} of them are up on the ledges, dropping off one at a time and coming straight back.`,
];
const SONG_DAWN_LINES = [
	() => `It is barely light, and the hedges are already deafening.`,
	() => `Somewhere in the dark the birds have started, all of them at once, and it carries a long way.`,
	() => `The whole park is singing and there is not enough light yet to see a single bird doing it.`,
];

// ── THE HAWK ─────────────────────────────────────────────────────────────────
// ⚠ ALWAYS ONE BIRD, so these lines never count. Every other species here opens with an n and a
// plural branch; a hawk is minFlock 1, maxFlock 1, and a sentence built to say "3 hawks" is a
// sentence waiting for a day somebody retunes the row and does not notice the prose followed.
//
// ⚠ AND NOTHING HERE SAYS IT IS HUNTING. The stoop is derived on both surfaces and either it is
// happening at this moment or it is not; a room description that announced a kill every time you
// walked in would be claiming an event that did not occur. What these say is that it is UP THERE,
// which is the true and much better sentence.
// ⚠ AND THE PERCH IS WHERE THE HUNT HAPPENS, which is the one thing these lines may imply and
// still never assert. A perched hawk’s stoop is scheduled in the perch phase (PERCH_STOOP_AT in
// birds.js) and is derived on both surfaces, so either it is going in at this instant or it is not.
// What a room may say is that the bird is up there with a view, because that is true whenever it
// is true. See the ⚠ on the ground pool: nothing here announces a kill.
const HAWK_PERCH_LINES = [
	() => `A hawk sits on top of a rock spire out on the flat, facing into the wind, and hasn't moved since you first saw it.`,
	() => `There's a hawk on the highest thing for a long way round, which isn't very high, watching the ground.`,
	() => `Something big and brown is hunched on a snag ahead, looking down at the grass rather than at you.`,
];
const HAWK_GROUND_LINES = [
	() => `A hawk is down in the scrub with its wings spread over something, and doesn't look up as you pass.`,
	() => `A hawk stands out in the open with its back to you, doing nothing at all with great attention.`,
];
// ⚠ THE WEATHER TELL, IN WORDS. When the weather is keeping it down (weatherTell in birds.js) the hawk
// is not resting, it is waiting something out, and that is the thing a player can learn to read.
const HAWK_WARY_LINES = [
	() => `A hawk sits hunched low on a rock with its feathers puffed out, facing into the wind. It has no plans to go up today.`,
	() => `There's a hawk tucked down out of the wind, not hunting, not watching anything in particular. It looks like it knows something.`,
];
const HAWK_AIR_LINES = [
	() => `A hawk is up in a long slow spiral, not beating its wings, going nowhere in particular and getting higher while it does.`,
	() => `Something big turns overhead on a fixed pair of wings. The smaller birds have gone quiet.`,
	() => `A hawk hangs a long way up, circling. It has been there a while.`,
];

// ── THE PEREGRINE ──────────────────────────────────────────────────────────────
// The city's hunter, and a different animal from the hawk out on the flat: a falcon that treats a
// tower as a cliff, sits on it most of the day, and takes pigeons out of the air. Always one bird,
// for the hawk's reason. Nothing here announces a kill, for the hawk's reason too: the stoop is
// derived on both surfaces and either it is happening now or it is not.
const PEREGRINE_PERCH_LINES = [
	() => `A falcon sits on a setback high up the tower, slate-backed and very upright, with the whole street under it.`,
	() => `There's a peregrine on the corner of a ledge a long way up. The pigeons below haven't noticed it, or they have and are pretending.`,
	() => `Something small and dark is sitting on the edge of the roofline, very still, facing out. It was there before you arrived.`,
];
const PEREGRINE_GROUND_LINES = [
	() => `A falcon is down on a low wall, plucking something, and a drift of grey feathers is blowing away from it down the street.`,
	() => `A peregrine stands on the pavement over what's left of a pigeon, and gives you a look that says it has no plans to share.`,
];
const PEREGRINE_AIR_LINES = [
	() => `A falcon goes over the rooftops fast and level, a few quick stiff beats and then a glide, and it's gone behind the next block.`,
	() => `Something small and sharp-winged is circling high over the street. Every pigeon on it has gone quiet.`,
	() => `A peregrine hangs on the wind above the towers, wings half closed, looking down.`,
];

// ── THE VULTURES ─────────────────────────────────────────────────────────────
// The hawk's opposite, and the split is worth keeping in mind when writing for either: a hawk is
// something you watch go over, and this is something you walk up to. So the ground pool is the
// larger one here, which is the reverse of every other species in this file.
//
// ⚠ AND THE GROUND LINES SAY WHAT THEY ARE STANDING ON. No carcass is modelled and none needs to
// be, because the flock itself is the evidence: the species clusters at 0.09 tiles where a goose
// spreads to 0.34, so several birds crowded onto one spot in open waste already reads as a kill.
// The prose names the thing the picture is already describing. It never names WHAT died beyond
// the one line that says nobody can tell any more, because a vulture cannot tell either.
//
// ⚠ TONE: matter-of-fact, never gory and never funny. This is the most ordinary thing in the
// world happening to somebody, and the horror is entirely in it being ordinary. A punchline here
// would be the one thing that makes it cheap.
const VULTURE_GROUND_LINES = [
	(n) => `${n === 1 ? "A vulture has" : `${n} vultures have`} something down in the dirt and ${n === 1 ? "is" : "are"} taking ${n === 1 ? "its" : "their"} time about it.`,
	(n) => `${n} of them are hunched over the same patch of ground, shoulder to shoulder, working.`,
	(n) => `${n === 1 ? "A vulture stands" : `${n} vultures stand`} in a knot out on the flat. Whatever is under them has been there a while.`,
	(n) => `There is a dark crowd of ${n} on the ground ahead. Boots, maybe. It is hard to say from here and it will not be any easier close up.`,
	(n) => `${n} vultures lift off a few feet as you come on, settle again behind you, and carry on.`,
];
const VULTURE_AIR_LINES = [
	(n) => `${n} vultures are turning a long way up, not flapping, going round and round over the same piece of ground.`,
	() => `Something is circling very high and in no hurry. There are several of them, and they are all circling the same thing.`,
	(n) => `A ring of ${n} hangs over the waste ahead, wheeling. They have found something, or they are about to.`,
];

// ── THE POND BIRDS ───────────────────────────────────────────────────────────
// The heron is one bird and always one; the ducks are a party. Neither is remarkable to anyone who
// lives here, so they are said plainly.
const HERON_GROUND_LINES = [
	() => `A grey heron stands in the reeds up to its knees, dead still, looking at the water.`,
	() => `A heron is wading the shallows a step at a time. It stops, waits, and stabs, and comes up with nothing.`,
	() => `A heron watches you from the edge of the reeds with one yellow eye and decides you can stay for now.`,
];
const HERON_AIR_LINES = [
	() => `A heron goes over low and slow, neck folded back, legs trailing, and croaks once like a door.`,
	() => `Something big lifts out of the reeds on bowed grey wings, complains about it, and settles further along.`,
];
const DUCK_WATER_LINES = [
	(n) => `${n === 1 ? "A mallard paddles" : `${n} mallards paddle`} about on the water, tipping up every so often with their tails in the air.`,
	(n) => `${n === 1 ? "A duck is" : `${n} ducks are`} out on the water, quacking at each other about nothing much.`,
	(n) => `${n === 1 ? "A drake sits" : `${n} ducks sit`} along the edge of the reeds, green heads shining when the light catches them.`,
];
const DUCK_AIR_LINES = [
	(n) => `${n} ducks come over fast and low, wings whistling, and drop onto the water in a spray.`,
	() => `A party of mallards gets up off the water all at once, quacking, and goes round.`,
];

const BIRD_LINES = {
	goose: { walk: GOOSE_GROUND_LINES, raft: GOOSE_WATER_LINES, air: GOOSE_AIR_LINES },
	gull: { walk: GULL_GROUND_LINES, raft: GULL_WATER_LINES, air: GULL_AIR_LINES, inland: GULL_INLAND_LINES, perch: GULL_PERCH_LINES },
	// ⚠ NO `inland` FOR A PIGEON, and it would be meaningless if there were: the inland pool exists
	// to say a bird is somewhere it does not belong, and a pigeon on tarmac is a pigeon at home.
	pigeon: { walk: PIGEON_GROUND_LINES, raft: PIGEON_GROUND_LINES, air: PIGEON_AIR_LINES, perch: PIGEON_PERCH_LINES },
	songbird: { walk: SONG_GROUND_LINES, raft: SONG_GROUND_LINES, air: SONG_AIR_LINES, dawn: SONG_DAWN_LINES, perch: SONG_PERCH_LINES },
	// ⚠ NO `raft` FOR A HAWK, and unlike the pigeon's missing `inland` this one can never be
	// reached rather than merely being meaningless: nothing in its habitat table is water, so
	// `habitatState` only ever answers 'walk' for it.
	hawk: { walk: HAWK_GROUND_LINES, air: HAWK_AIR_LINES, perch: HAWK_PERCH_LINES, wary: HAWK_WARY_LINES },
	peregrine: { walk: PEREGRINE_GROUND_LINES, air: PEREGRINE_AIR_LINES, perch: PEREGRINE_PERCH_LINES },
	// ⚠ NO `raft`, for the hawk's reason: nothing in the habitat table is water, so
	// `habitatState` only ever answers 'walk' and a water pool could never be reached.
	vulture: { walk: VULTURE_GROUND_LINES, air: VULTURE_AIR_LINES },
	heron: { walk: HERON_GROUND_LINES, air: HERON_AIR_LINES },
	duck: { walk: DUCK_WATER_LINES, raft: DUCK_WATER_LINES, air: DUCK_AIR_LINES },
};
// The grounds a gull is only on because the weather drove it there — see GULL_WEATHER in birds.js.
const INLAND_GROUND = new Set(["concrete", "asphalt", "citycore", "marquee", "freight"]);

function gooseLine(zone) {
	const t = zone?.flags?.terrain;
	if (!t) return "";
	const gx = zone.grid_x, gy = zone.grid_y;
	if (gx == null || gy == null || (gx === 0 && gy === 0)) return "";
	if (zone.flags?.is_building || zone.flags?.building_type) return "";
	// ⚠ THE WEATHER IS THE DAY'S HEADLINE AND IS PASSED IN, exactly as the hour is. The renderer
	// gets the same single value over the wire, which is what lets a gull be ashore in the picture
	// and ashore in this sentence at the same moment — a per-cell reading could not promise that.
	const weather = getEnvironmentState()?.weatherType || "";
	// ⚠ THE PLACE, NOT THE PAINT. `flags.terrain` says what the ground is made of and says nothing
	// about whether anybody lives on it — Coldwater's streets are painted redrock, so asking the
	// terrain put the pigeon on ONE tile in the entire world and left the gull unable to do
	// anything but float. The city is where the buildings are and the dock is the water's edge
	// among them; `tileSurroundings` counts those two facts off the map and `placeOf` — shared
	// with the windscreen, so both surfaces answer the same — turns them into a place.
	const sur = tileSurroundings(zone);
	const sid = speciesAt(placeOf(t, sur.bld, sur.shore), gx, gy, { weather, airfield: !!zone.flags?.airfield_id });
	if (!sid) return "";
	const habitat = habitatState(sid, placeOf(t, sur.bld, sur.shore));
	if (!habitat) return "";
	if (!birdDaylight(sid, getGameHour())) return "";
	const flock = flockAt(gx, gy, 1, sid, placeOf(t, sur.bld, sur.shore));
	if (!flock) return "";
	// ⚠ THE YEAR AND THE HOUR REACH THE SIZE, AND THIS SURFACE MUST HAND OVER THE SAME PAIR THE
	// WINDOW DOES. A starling's flock is two orders of magnitude bigger at a midwinter dusk than on
	// a July afternoon — see BIRD_TUNE in birds.js — so handing one surface the season and not the
	// other is the room saying a cloud of hundreds is going up over a park the windscreen has drawn
	// with a party of nine on it, which is the disagreement this whole module exists to prevent.
	// ⚠ AND THE WEATHER TELL: today's headline and tomorrow's forecast, the pair the window is pushed,
	// so a hawk sitting tight before a storm is sitting tight in both.
	const st = flockState(flock, Date.now(), null, { ...getBirdClock(), doy: doyOf(getGameDate()),
		wx: [weather, getForecast()?.[1]?.weatherType || null] });
	const set = BIRD_LINES[sid] || BIRD_LINES.goose;
	// ⚠ THE DAWN POOL OUTRANKS THE FLOCK'S OWN STATE, which no other species needs. For the other
	// three the sentence describes what the birds are doing; at first light the whole point is that
	// you cannot see them, so what they happen to be doing is not the fact worth reporting.
	const hr = getGameHour();
	const dawn = set.dawn && SPECIES[sid]?.song
		&& Math.abs(hr - SPECIES[sid].song.peak) < SPECIES[sid].song.span * 0.6;
	// ⚠ THE BUILDING NEXT DOOR IS THE MOST THIS SIDE CAN KNOW, and it is deliberately a weaker test
	// than the renderer’s. `perchedNow` is shared and both surfaces get the same answer out of it;
	// what differs is what counts as somewhere to stand, because a LEDGE is a captured mass segment
	// and this process has no geometry at all. So the room asks whether there is a building against
	// this tile — `sur.bld` is already counted for `placeOf` — and the window asks whether that
	// building actually yielded a ledge. They part company only on a building carrying no ledge
	// anywhere, which is 11 of the city’s 375 (`npm run gl:perch` prints the count), and there the
	// room says the birds are up while the window leaves them on the deck. Closing it would mean
	// shipping the shape capture to the server, which is a lot of machinery for eleven buildings.
	const perched = set.perch && !st.airborne && sur.bld > 0 && perchedNow(flock, Date.now());
	// The weather tell is strong enough that the bird is waiting it out rather than resting.
	const wary = set.wary && !st.airborne && weatherTell(weather, getForecast()?.[1]?.weatherType || null, getBirdClock().hour) >= 0.5;
	const pool = dawn ? set.dawn
		: st.airborne ? set.air
			: wary ? set.wary
			: perched ? set.perch
				: (!st.airborne && set.inland && INLAND_GROUND.has(t)) ? set.inland
					: habitat === "raft" ? set.raft : set.walk;
	// Deterministic off the tile, so a field keeps its own sentence rather than rerolling one every
	// time somebody walks back into it.
	const line = pool[(gx * 7 + gy * 13) % pool.length](st.n, SKEIN_SHAPE[skeinForm(flock).form]);
	return `\n<span class="ambient-row">${line}</span>`;
}

// THE SKY TRAFFIC over this tile (docs/proposals/ambient-traffic.md). The same arithmetic GLASS draws
// the cars from (client/shared/sky-traffic.js), so the sentence and the picture name the same car.
// Outdoors only, and only what's near enough to hear: overhead, or on a pad beside you.
const SKY_NAMES = { merlin: "Corvane Merlin", regent: "Castellan Regent", wolverine: "Brakk Wolverine", hornet: "Vex Hornet",
	hedgehog: "Brakk Hedgehog" };
const SKY_PASS = { merlin: "whines over", regent: "slides over", wolverine: "roars over", hornet: "buzzes over",
	hedgehog: "snarls over" };
const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
function skyLine(zone) {
	const gx = zone?.grid_x, gy = zone?.grid_y;
	if (gx == null || gy == null || (gx === 0 && gy === 0) || (zone.grid_z ?? 0) !== 0) return "";
	if (zone.flags?.is_building || zone.flags?.building_type || zone.flags?.indoors) return "";
	const c = skyTrafficNear(SKY_LANES, gx, gy, 2, Date.now(), getGameHour(), 1)[0];
	if (!c) return "";
	const name = SKY_NAMES[c.cls] || "hover car";
	const an = /^[aeiou]/i.test(name) ? "An" : "A";
	if (c.onGround) return `\n<span class="ambient-row">${an} ${name} sits on the pad with its fans ticking over.</span>`;
	const dir = COMPASS[Math.round((((c.hdg % 360) + 360) % 360) / 45) % 8];
	const low = c.alt < 400 ? ", low enough to read the plate" : "";
	return `\n<span class="ambient-row">${an} ${name} ${SKY_PASS[c.cls] || "goes over"}, heading ${dir}${low}.</span>`;
}

export async function describeZone(zone, player, out = {}) {
	const vis = getZoneVisibility(zone.id);
	// Per-player perception seam: a carried light source (e.g. a lit flashlight)
	// can raise how bright THIS player sees the room, applied before any darkness
	// gating below. A plugin returns an adjusted visibility object, or undefined
	// to leave the zone visibility as-is.
	const perceived = await fireHook("visibility.perceive", player, vis, zone);
	if (perceived) {
		vis.category = perceived.category;
		vis.visibility = perceived.visibility;
	}
	// SIGHT ACUITY, applied after the light-source hook rather than inside it —
	// `fireHook` keeps only the last handler's answer, so a keen-eyed player
	// holding a flashlight would otherwise get one or the other. Applied here it
	// is a relative shift on whatever the light already achieved, so the two
	// compose: the torch raises the room, the eye raises it one further.
	//
	// Read synchronously on purpose. This is the every-move path.
	const sight = acuitySync(player, "sight");
	if (sight) {
		const shifted = shiftVisibility(vis, Math.round(sight));
		vis.category = shifted.category;
		vis.visibility = shifted.visibility;
	}
	// An organ that does not use light at all. Thermal pits and echolocation
	// answer a different question from sharp eyes, which is why this is not
	// folded into the acuity shift above: a keener eye is worth nothing in a
	// pitch-black room, and a heat sense does not care that the room is dark.
	//
	// Deliberately lifts to `dim` rather than to full light. You are not seeing
	// the room, you are seeing what is warm in it, and the prose downstream is
	// still the low-light prose.
	if (vis.category === "pitch_dark" && mutationSeesInDark(player)) {
		const lifted = shiftVisibility(vis, 2);
		vis.category = lifted.category;
		vis.visibility = lifted.visibility;
	}
	out.vis = vis;
	if (vis.category === "pitch_dark") {
		const windows = getWindowsForZone(zone.id);
		const windowHint = windows.length
			? ` You can barely make out the outline of ${windows.length === 1 ? "a window" : "some windows"}, but ${windows.some((w) => w.curtain_open) ? "no light comes through" : "the curtains are drawn"}.`
			: "";
		const { buildings, rooms, plain } = getConnectedDestinations(zone);
		let darkDesc =
			`<span class="zone-name">${roomDisplayName(zone)}</span>\n` +
			`<span class="light-level light-dark">It's completely dark here. You can't make out your surroundings.${windowHint}</span>`;
		if (plain.length) {
			// In pitch dark you can feel for openings but can't read where they lead.
			const exitLinks = plain.map((p) => {
				const door = doorOnLink(zone.id, p.direction, p.targetId);
				if (door && !door.is_open && door.hp > 0) {
					const dirLabel =
						p.direction.charAt(0).toUpperCase() +
						p.direction.slice(1);
					const doorName = door.name || "Door";
					return `<span class="dir-tag">[${dirLabel}]</span> <span class="action-link door-link" data-action="open" data-target="door ${p.direction}" title="Open ${doorName}">${doorName}</span>`;
				}
				return destLink(p.direction, null, "exit-link");
			});
			darkDesc += `\n\n<span class="exits-row"><span class="exits-label">Exits:</span> ${exitLinks.join(", ")}</span>`;
		}
		// A signal is a LIGHT, so it survives the darkness gate that hides everything else here —
		// coloured lamps over a junction are precisely the thing you can still make out when the
		// street around them has gone black, and a dead one reads as part of that same blackness.
		{
			const sig = junctionSignalLine(zone);
			if (sig) darkDesc += sig;
		}
		if (buildings.length) {
			const links = buildings.map((b) =>
				destLink(b.direction, b.name, "building-link"),
			);
			darkDesc += `\n<span class="buildings-row"><span class="buildings-label">Buildings:</span> ${links.join(", ")}</span>`;
		}
		if (rooms.length) {
			const links = rooms.map((r) =>
				destLink(r.direction, r.name, "room-nav-link"),
			);
			darkDesc += `\n<span class="rooms-row"><span class="rooms-label">Rooms:</span> ${links.join(", ")}</span>`;
		}
		return darkDesc;
	}

	const gate = LIGHT_GATE[vis.category] || {};
	const isDark = !!gate.dark;
	const isDim = !!gate.dim;
	const hideItems = isDark || !!gate.hideItems;

	const { buildings, rooms, plain } = getConnectedDestinations(zone);
	const enemies = isDark ? [] : getZoneEnemies(zone.id);
	// Per-viewer people-transforms ride the same rule as the furniture ones: a
	// no-op for anybody not tripping, and COPIES, never the shared world rows.
	const npcs = gate.hideNpcs ? [] : applyNpcTransforms(player.id, getZoneNpcs(zone.id));
	const corpses = isDark ? [] : getZoneCorpses(zone.id);
	// Per-viewer hallucinated entities (trip plugin). They render into the real
	// NPC/Hostile lines so they're indistinguishable from real presences. Hidden
	// in the dark like everything else; the deliriant fills a lit room, not a
	// blind one. Split by kind: people join "NPCs here:", beasts join "Hostiles:".
	const phantoms = isDark || gate.hideNpcs ? [] : getPhantomsInZone(player.id, zone.id);
	const phantomPeople = phantoms.filter((p) => p.kind === "person");
	// Conjured OBJECTS get their own line rather than joining the hostiles: a
	// psychedelic turns the room strange, it does not populate it with monsters.
	// These exist so a room with nothing to transform still transforms.
	const phantomObjects = phantoms.filter((p) => p.kind === "object");
	const phantomBeasts = phantoms.filter((p) => p.kind !== "person" && p.kind !== "object");
	// Sneakers this viewer has not clocked are simply not in the room as far as
	// they are concerned — per viewer, so the same crouched player can be listed
	// for one person and absent for another. One Set lookup, no query.
	// Per-viewer people-transforms apply to real players exactly as they do to
	// NPCs — a room where the bartender is a heron and the three drinkers are
	// plainly themselves reads as a bug in the bartender. Returns COPIES and
	// leaves `handle` alone; only the label below reads the seen name.
	const others = isDark
		? []
		: applyPlayerTransforms(
				player.id,
				getZonePlayers(zone.id).filter(
					(p) => p.id !== player.id && !isHiddenFrom(p, player.id),
				),
			);

	// Offline sleepers, ground items and junction boxes in ONE statement. They
	// were three queries under a Promise.all: one round trip of latency, but three
	// pool slots on every move and look, and the client re-looks a room each time
	// somebody passes through it. zoneGens is consumed ~200 lines down (Installed:
	// list). Furniture comes from the world cache (write-funneled in world.js).
	// Per-viewer object transforms (a psychedelic making the room misbehave). A
	// no-op for anyone not tripping, and it returns COPIES — the rows out of
	// getZoneFurniture are shared by everyone in the room.
	const furniture = applyTransforms(player.id, getZoneFurniture(zone.id));
	let sleepingBodies = [], groundItems = [], zoneGens = [];
	if (!isDark || !hideItems) {
		const { rows: [row] } = await query(
			`SELECT
			   (SELECT COALESCE(json_agg(json_build_object('handle', handle)), '[]')
			      FROM players WHERE $3 AND offline_sleeping=TRUE AND current_zone=$1) AS sleepers,
			   (SELECT COALESCE(json_agg(json_build_object('id', id, 'item_id', item_id, 'quantity', quantity)), '[]')
			      FROM player_inventory WHERE $4 AND player_id=$2 AND container_id IS NULL) AS ground,
			   (SELECT COALESCE(json_agg(json_build_object('name', name, 'status', status)), '[]')
			      FROM generators WHERE $3 AND zone_id=$1 AND generator_type='junction_box') AS gens`,
			[zone.id, `_ground_${zone.id}`, !isDark, !hideItems],
		);
		sleepingBodies = row.sleepers;
		zoneGens = row.gens;
		// Item templates decorate from the boot-loaded items cache (was a JOIN).
		// Rows whose template vanished drop, matching the old INNER JOIN.
		for (const pi of row.ground) {
			const it = getItem(pi.item_id);
			if (it) groundItems.push({ ...pi, name: it.name, tags: it.tags });
		}
	}
	// PD street cams: woven into the room prose as a dim aside rather than listed
	// as objects. Dark hides them (not a light source); concealed ones stay hidden.
	const cameras = isDark
		? []
		: furniture.filter(
				(f) => f.object_type === "security_device" && !f.flags?.concealed,
			);
	const cameraAside = !cameras.length
		? ""
		: ` <span class="text-dim">${cameras.length === 1 ? "A " : ""}<span class="action-link furniture-link" data-action="examine" data-target="cam" title="Examine camera">${cameras.length === 1 ? "camera" : "Cameras"}</span> ${cameras.length === 1 ? "watches" : "watch"}, unblinking.</span>`;

	// Furniture partition — shared by the woven prose aside (below, folded into
	// room-desc) and the plain Furniture list further down. Plugins may claim
	// pieces for their own panel; suppressed ids and concealed pieces drop from
	// both. In the dark only lights survive, so woven (non-light) pieces auto-hide
	// like the cameras. Computed once here so the aside is ready for room-desc.
	const furniturePanel =
		!isDark && furniture.length
			? await fireHook("zone.furniturePanel", zone, furniture, player)
			: null;
	const furnitureSuppress = new Set(furniturePanel?.suppressIds || []);
	const visibleFurniture = (isDark
		? furniture.filter((f) => f.object_type === "light")
		: furniture
	).filter((f) => !furnitureSuppress.has(f.id) && !f.flags?.concealed);
	const pairedSubBoxes = subBoxIds(visibleFurniture);
	const { hidden: openDisguises, standsIn } = standIns(visibleFurniture);
	// Everything eligible for a tier: cameras have their own aside, the smaller
	// half of a mutually-paired appliance (a fridge's freezer box) is redundant
	// with the half that's listed, and an open concealment cabinet has stood aside
	// for the piece it was hiding.
	const tierable = visibleFurniture.filter(
		(f) =>
			f.object_type !== "security_device" &&
			!pairedSubBoxes.has(f.id) &&
			!openDisguises.has(f.id),
	);
	// Occupancy is resolved by NAME (furnitureOccupants matches sittingOn against
	// the name), so with four identical stools and one sitter every row would
	// claim the same occupant. Attribute the occupants to the FIRST row of each
	// name and let the remainder group as free — one taken plus three free still
	// counts to four, and it beats printing the same sitter four times.
	const seatedHere = getZonePlayers(zone.id);
	const inUse = await contributedOccupants(zone, player);
	const occupiedIds = new Set();
	const occupiedEntries = [];
	const occNamed = new Set();
	for (const f of tierable) {
		const key = (f.name || "").toLowerCase();
		// Contributed occupancy is per-ROW and so never name-deduped: two washers
		// running at once are two lines, where two people on the same-named bench
		// are still one.
		const used = inUse.get(f.id) || [];
		let occ = [];
		if (!occNamed.has(key)) {
			occ = furnitureOccupants(f.name, seatedHere, npcs, player);
			if (occ.length) occNamed.add(key);
		}
		const seated = occ.length > 0;
		occ = [...occ, ...used];
		if (!occ.length) continue;
		occupiedIds.add(f.id);
		occupiedEntries.push({ f, occ, seated });
	}
	const wovenPieces = tierable.filter(
		(f) => f.flags?.woven && !occupiedIds.has(f.id),
	);
	const untiered = tierable.filter(
		(f) => !f.flags?.woven && !occupiedIds.has(f.id),
	);
	// SCENERY. Suppressed in the dark, where visibleFurniture is lights only and
	// a verbless lamp is the one thing you actually need to find.
	// LEAN-ONLY. A piece whose one verb is `lean` (a railing, a counter, a wall
	// of lockers) is part of the room, not something to use: its description's
	// first sentence goes into the prose at the bottom, still clickable, and it
	// stays off the Furniture list. Same in the dark rule as scenery.
	const leanPieces = isDark
		? []
		: untiered.filter((f) => isLeanOnlyPiece(f, player));
	const leanIds = new Set(leanPieces.map((f) => f.id));
	const sceneryPieces = isDark
		? []
		: untiered.filter((f) => !leanIds.has(f.id) && isSceneryPiece(f, player));
	const sceneryIds = new Set([...sceneryPieces.map((f) => f.id), ...leanIds]);
	// STANDING. Clustered by object_type, then alphabetical inside each cluster.
	// The type itself is never printed — this only stops the line reading as a
	// random jumble (furniture rows come out of the world cache in DB insertion
	// order, which isn't even stable across a content rewrite). Unlisted types
	// sort after the known ones, alphabetically by type, so a new object_type
	// slots in somewhere sane without touching this table.
	// A revealed piece sorts as the cabinet it replaced, so opening a wall swaps
	// one entry for another in place instead of shuffling the whole line.
	const sortAs = (f) => standsIn.get(f.id) || f;
	const plainFurniture = untiered
		.filter((f) => !sceneryIds.has(f.id))
		.sort((a, b) => {
			const sa = sortAs(a);
			const sb = sortAs(b);
			const ra = furnitureSortRank(sa);
			const rb = furnitureSortRank(sb);
			if (ra !== rb) return ra - rb;
			const ta = sa.object_type || "furniture";
			const tb = sb.object_type || "furniture";
			if (ta !== tb) return ta.localeCompare(tb);
			return (sa.name || "").localeCompare(sb.name || "");
		});
	const furnitureAside = [
		weaveFurniture(wovenPieces, player),
		weaveOccupied(occupiedEntries, player),
	]
		.filter(Boolean)
		.join(" ");
	const sceneryLine = sceneryProse(sceneryPieces, player, zone.id);

	// Header line: name and the danger tag sit together so the [SAFE]/[LETHAL]
	// chip reads as a label on the room rather than a separate line.
	const dangerNow = zoneDanger(zone);
	// The room's own name, for a viewer whose room is misbehaving. `data-morph`
	// carries the real one so the pane plays the change rather than printing it.
	const seenRoomName = getRoomTransformName(player.id, zone.id);
	const roomNameSpan = seenRoomName
		? `<span class="zone-name" data-morph="${escAttr(roomDisplayName(zone))}">${seenRoomName.charAt(0).toUpperCase()}${seenRoomName.slice(1)}</span>`
		: `<span class="zone-name">${roomDisplayName(zone)}</span>`;
	let desc =
		roomNameSpan +
		` <span class="zone-danger zone-danger-${dangerNow}">[${dangerNow.toUpperCase()}]</span>`;
	const zoneRad = getZoneRadiation(zone);
	if (zoneRad > 0)
		desc += ` <span class="rad-warning">☢ RAD:${zoneRad}</span>`;
	// PvP is the default law everywhere — sanctuary is the exception worth a chip.
	// (The old ⚔ PVP chip read a display-only column no law ever enforced.)
	if (isSanctuary(zone)) desc += ` <span class="safe-warning">⛨ SANCTUARY</span>`;
	// District tag: roots which neighborhood this room belongs to, coloured to
	// match the map's land-use key. Cheap, constant, always shown.
	const district = districtFor(zone);
	desc += `\n<span class="zone-district" style="color:${district.color}">· ${district.name} ·</span>`;
	if (gate.line) {
		desc += `\n<span class="light-level ${gate.line[0]}">${gate.line[1]}</span>`;
	}
	// (zone, player) — the viewer is passed so a hook can render a per-player
	// panel (the elevator car's floor readout depends on who's riding it).
	//
	// GATHERED, not fired: a room is not a single fact. Six plugins register this
	// hook (aa-sites, elevator, flight, graffiti, storefront, voidwalking, yacht)
	// and they can co-occur — a tagged wall on an airfield tile is both things at
	// once. Under fireHook the last-loaded plugin silently ATE the others' line;
	// every contributor already returns undefined outside its own case, so joining
	// them can't duplicate anything, it can only stop losing text.
	//
	// GATHERED HERE, PRINTED LATER (below the prose). These lines describe THINGS
	// THAT ARE IN THE ROOM — a tag on the shopfront, a shop's shutter, an elevator's
	// floor readout — so they read with the authored prose, not up among the
	// [SAFE]/district/light chips, which are a status header about the tile. The
	// gather stays here because it is the async step; only the placement moved.
	const roomLines = (await gatherHook("zone.describeRoom", zone, player)).filter(Boolean);
	// Truncate description based on light level — less light, fewer details.
	const sentences = zone.description.match(/[^.!?]+[.!?]+(\s|$)/g) || [
		zone.description,
	];
	const zoneDesc = isDark
		? sentences[0].trim()
		: isDim
			? sentences.slice(0, 2).join(" ").trim()
			: zone.description;
	let weatherLine = "";
	// WEATHER IN AN UNREAL PLACE. Two cases the ordinary rule cannot serve:
	//
	//  1. A dream room is flagged interior, so it never got weather at all — and
	//     weather is most of what sells a place as somewhere. A dreamscape's is
	//     authored per template and is deliberately impossible: rain indoors,
	//     light with no source, a sky where there is no sky.
	//  2. Standing outside on a psychedelic, the weather is REAL and doing
	//     something it should not. Warping the line rather than replacing it keeps
	//     the actual conditions legible — you are still in the rain, the rain has
	//     simply stopped behaving.
	//
	// Both are per-viewer, and both are pure description: nothing here touches the
	// weather sim, so gear, temperature and hazard channels are unaffected.
	if (zone.dreamWeather) {
		weatherLine = ` <span class="msg-ambient">${zone.dreamWeather}</span>`;
	} else if (!isInteriorZone(zone) && vis.category !== "pitch_dark") {
		const wd = getWeatherDescription(zone.id);
		if (wd) {
			const warp = getWeatherWarp(player.id, zone.id);
			weatherLine = warp ? ` ${wd} <span class="msg-ambient">${warp}</span>` : ` ${wd}`;
		}
	}
	// Skyline landmark: a fixed compass for the district. Outdoor + lit only (you
	// can't sight a landmark indoors or in the dark), and not when you're standing
	// in the landmark zone itself. Bearing is read off the grid coords.
	let skylineLine = "";
	if (!isInteriorZone(zone) && !isDark && district.landmark && district.skyline && zone.id !== district.landmark) {
		const lm = getZone(district.landmark);
		if (
			lm && lm.map_id === zone.map_id &&
			lm.grid_x != null && zone.grid_x != null &&
			(lm.grid_z ?? 0) === (zone.grid_z ?? 0)
		) {
			const dir = skylineBearing(lm.grid_x - zone.grid_x, lm.grid_y - zone.grid_y);
			if (dir) skylineLine = ` <span class="text-dim">To the ${dir}, ${district.skyline}.</span>`;
		}
	}
	// A psychedelic re-reads the ROOM ITSELF, for this viewer only. Appended rather
	// than replacing the authored prose: the place is still the place, it is simply
	// also doing something it should not. Applied regardless of what furniture is
	// here, which is what makes a trip on a bare street corner still a trip.
	const roomWarp = getRoomTransform(player.id, zone.id);
	const warpLine = roomWarp ? ` <span class="msg-ambient">${roomWarp}</span>` : "";
	// EVERYTHING CLICKABLE PRINTS ABOVE THE PROSE. The header is set aside here,
	// the prose block (description through the stains) is built into `desc` and
	// set aside in turn, and the lists after it (items, furniture, people, exits,
	// buildings, rooms) are joined back in between the two at the return, followed
	// by `actionable`: plugin rows with a link in them (an airfield's hangar bay and
	// charter, an elevator's floors, a shop's shutter), the flat's rent and status,
	// and the woven furniture sentences. The pane is capped at 65% of the column
	// and scrolls, so whatever comes second is what a long room cuts off, and the
	// rows you click are the part that changes. On desktop the pane's auto-fit
	// ends at the last node before .room-desc (client main.js fitAuto), so the
	// prose sits under the bar until the player drags it down; keep .room-desc
	// first in the prose block and a direct child of the pane. room-brief.js
	// reads lines by class, so it doesn't care about order.
	const header = desc;
	desc = "";
	desc += `\n<span class="room-desc">${zoneDesc}${weatherLine}${skylineLine}${warpLine}${describeBuildingDiscovery(buildings)}</span>`;
	// A plugin row is actionable if it carries a link; one that doesn't (a tag on
	// the wall) is prose about the room and stays with the description.
	const isActionable = (line) => /\bdata-(?:action|raw-cmd|cmd)=|class="[^"]*\baction-link\b/.test(line);
	const proseLines = roomLines.filter((l) => !isActionable(l));
	if (proseLines.length) desc += `\n${proseLines.join("\n")}`;
	// First-visit tone-setting lore (per-player, new-account-only) — a plugin
	// decides whether this player has earned an introduction to this zone and
	// returns the shimmering block, or nothing. Player is passed so eligibility
	// and "already seen" can be resolved per account.
	if (!isDark) {
		const introLore = await fireHook("zone.introLore", zone, player);
		if (introLore) desc += `\n${introLore}`;
	}
	let actionable = roomLines.filter(isActionable).map((l) => `\n${l}`).join("");
	actionable += await describeApartmentStatus(zone);
	actionable += describeRentStatus(zone, player);
	// The woven paragraph: the scenery sentence (static furnishings, each noun a
	// link), then the woven pieces, the taken seats and the PD cams. Every noun in
	// it clicks, so it goes above the description with the rest. Its own line
	// (the leading "\n") so a log-rung brief can drop it without taking the row
	// above it along.
	const wovenProse = [sceneryLine, `${furnitureAside}${cameraAside}`.trim()].filter(Boolean).join(" ");
	if (wovenProse) actionable += `\n<span class="room-furniture">${wovenProse}</span>`;

	const outcastResponse = getCustodianOutcastResponse(zone, player);
	if (outcastResponse) {
		desc += outcastResponse.message;
		if (outcastResponse.hostile) {
			const lastHit = turretCooldowns.get(player.id) || 0;
			if (Date.now() - lastHit > 8000) {
				turretCooldowns.set(player.id, Date.now());
				const dmg = Math.floor(Math.random() * 8) + 6;
				player.hp = Math.max(1, player.hp - dmg);
				player._resDirty = true; // flushDirtyResources persists it within a second
				desc += `\n<span class="death-message">The turret fires. -${dmg} HP. (${player.hp}/${player.hp_max})</span>`;
			}
		}
	}

	const zoneStains = zone.stains || {};
	const stainEntries = Object.entries(zoneStains).filter(
		([, count]) => count > 0,
	);
	if (stainEntries.length && !isDark) {
		const ZONE_STAIN_DESCS = {
			urine: (n) =>
				n > 1
					? `The floor is wet in several places. The smell confirms it.`
					: `There's a wet patch on the floor. The smell tells the story.`,
			feces: (n) =>
				n > 1
					? `The floor is fouled in multiple spots. The smell is significant.`
					: `Something has been deposited on the floor here. The smell is notable.`,
			blood: (n) =>
				n > 1
					? `Dark stains are smeared across the floor in several places.`
					: `There's a dark stain on the floor.`,
			ejaculate: (n) =>
				n > 1
					? `There are dried white stains on the floor. Several of them.`
					: `There's a dried white stain on the floor.`,
			vomit: (n) =>
				n > 1
					? `Somebody has been very sick in here, more than once. The smell gets into your throat.`
					: `There's a splash of sick against the wall and across the floor.`,
			dirt: (n) =>
				n > 1
					? `There are muddy bootprints and grit all over the floor.`
					: `Somebody has walked mud in across the floor.`,
		};
		for (const [type, count] of stainEntries) {
			const fn = ZONE_STAIN_DESCS[type];
			if (fn)
				desc += `\n<span style="color:var(--yellow)">${fn(count)}</span>`;
		}
	}
	// Lean-only pieces close the prose: their own description sentence, clickable
	// so lean and examine still work from the pane and the smart bar.
	const leanProse = weaveFurniture(leanPieces, player);
	if (leanProse) desc += `\n<span class="room-furniture">${leanProse}</span>`;
	const prose = desc;
	desc = "";

	if (groundItems.length) {
		if (isDim) {
			desc += `<br>Something is lying on the ground nearby.</br>`;
		} else {
			// Group stackable items of the same type into a single "Nx name" mention;
			// non-stackable items are listed individually.
			const stacks = new Map();
			const mentions = [];
			for (const item of groundItems) {
				if (isStackable(item)) {
					const existing = stacks.get(item.item_id);
					if (existing) {
						existing.qty += item.quantity;
						continue;
					}
					const entry = { item, qty: item.quantity };
					stacks.set(item.item_id, entry);
					mentions.push(entry);
				} else {
					mentions.push({ item, qty: 1 });
				}
			}
			const itemMentions = mentions.map(({ item, qty }) => {
				const disp = titleCaseName(item.name);
				const label = qty > 1 ? `${qty}x ${disp}` : disp;
				return `<span class="action-link room-item" data-action="take" data-target="${escAttr(item.name)}" title="Take ${escAttr(disp)}">${label}</span>`;
			});
			desc += `\n<span class="items-label">Lying here:</span> ${itemMentions.join(", ")}`;
		}
	}

	// Furniture list — cameras and woven pieces already dropped out in the shared
	// partition above (plainFurniture); the panel/suppress were computed there too.
	if (plainFurniture.length) {
		// Grouped: four identical stools are one entry, and light state is in the
		// grouping key so an (on) lamp never merges with an (off) one. Occupancy
		// isn't here any more — an occupied piece was promoted to prose above.
		// Attachment resolves against the GROUPED list, and only between entries
		// that stand alone in it: four identical sets collapse to one label, and
		// there'd be no telling which of them the deck was under. Doing it here
		// rather than upstream keeps the claim and the render on the same list, so
		// a satellite can never be dropped from one without appearing in the other.
		const groups = collapseByKind(groupPieces(plainFurniture));
		const soloIds = new Set(groups.filter((g) => g.qty === 1 && !g.kind).map((g) => g.f.id));
		const { map: attachedMap, claimed: attachedIds } = attachChildren(
			plainFurniture.filter((f) => soloIds.has(f.id)),
			!loggedPanelsSync(player),
		);
		const standing = groups.filter((g) => !attachedIds.has(g.f.id));
		const furnitureLinks = standing.map((group) => {
			const { f, qty, kind } = group;
			const stateTag =
				f.object_type === "light"
					? ` <span class="light-state ${f.light_on ? "light-on" : "light-off"}">(${f.light_on ? "on" : "off"})</span>`
					: "";
			// Ship each piece's full affordance set so the mobile smart bar can
			// surface exactly the verbs it supports (sit/switch/watch/…).
			const verbs = furnitureVerbs(f, player);
			const actionsAttr = verbs.length ? ` data-actions="${verbs.join(" ")}"` : "";
			// data-target stays the SINGULAR name even on a counted group — the
			// label is a display convenience, the command still targets the piece.
			// A kind-collapsed entry labels by its head noun ("eight Lockboxes")
			// but still targets the first member, so a click examines a real row
			// and SIFT's ambiguity prompt lists the rest by name.
			// A hallucinated piece is named the way a thing in prose is named ("a
			// sleeping lion"), so the list label drops the article rather than
			// printing "A Sleeping Lion". Real furniture never carries one.
			const listName = String(f.name || "").replace(/^(?:a|an|the)\s+/i, "");
			// CAPITALISED here and lowercase in the woven-prose variant, and that is the difference
			// between a list entry and a phrase in a sentence: "Seven Dispensers" is a heading;
			// "…and seven dispensers along the wall" is not.
			const label = kind
				? `${countWord(qty)} ${titleCaseName(pluralName(kind))}`
				: qty === 1
					? titleCaseName(listName)
					: `${countWord(qty)} ${titleCaseName(pluralName(f.name))}`;
			// data-ftype carries the row's object_type through to CSS so each kind of
			// thing gets its own tint (see .furniture-link[data-ftype=…] in styles.css).
			// What it WAS, for the pane's letter-by-letter morph (render.js). Only
			// ever present on a piece a psychedelic is re-reading for this viewer.
			// `_morphFrom` is the comedown: the piece is itself again and this is
			// what the viewer had been seeing, so the same animation plays with its
			// two ends swapped. Either way the attribute means one thing — what
			// this name is changing FROM.
			const morphFrom = f._morphFrom || f._realName;
			const morphAttr = morphFrom
				? ` data-morph="${escAttr(titleCaseName(String(morphFrom).replace(/^(?:a|an|the)\s+/i, "")))}"`
				: "";
			// A light clicks through to its own switch rather than to examine — see
			// lightClick. The (on)/(off) tag beside it is what the click acts on.
			const click = authoredClick(f) || lightClick(f, player) || {
				action: "examine",
				target: f.name,
				title: `Examine ${f.name}`,
			};
			// Satellites (a deck under its television) print hanging off this entry,
			// clicking through to their own panel.
			const attached = (attachedMap.get(f.id) || [])
				.map((c) => attachedSpan(c, player))
				.join("");
			// ── THE EXPANDER ─────────────────────────────────────────────────────
			// A counted entry that stands for several DIFFERENT things opens instead of clicking
			// through. "Seven Dispensers" examining one dispenser answers a question nobody asked:
			// the click means "which seven?", so now it says so, in the pane, with no round trip.
			//
			// ⚠ ONLY WHEN THE MEMBERS DIFFER. Seven identical pieces would expand into seven
			// identical links — a longer way of printing the same row, with nothing to choose between
			// them, since examining any one of them is examining all of them. So the affordance
			// appears exactly when it has something to say, and an entry that really is seven of one
			// thing keeps the straight examine it always had.
			const members = group.members || [f];
			const distinct = [
				...new Map(members.map((m) => [String(m.name || "").toLowerCase(), m])).values(),
			];
			if (distinct.length > 1) {
				const rows = distinct
					.map((m) => {
						const mc = authoredClick(m) ||
							lightClick(m, player) || {
								action: "examine",
								target: m.name,
								title: `Examine ${m.name}`,
							};
						const mn = titleCaseName(String(m.name || "").replace(/^(?:a|an|the)\s+/i, ""));
						const n = members.filter(
							(x) => String(x.name || "").toLowerCase() === String(m.name || "").toLowerCase(),
						).length;
						const tail = n > 1 ? ` <span class="furn-count">×${n}</span>` : "";
						// Each member carries its own affordances, exactly as an uncounted piece does —
						// the mobile smart bar reads `data-actions` to know which verbs to offer, and a
						// piece that only became reachable by opening a group would otherwise arrive
						// with none of them.
						const mv = furnitureVerbs(m, player);
						const mActions = mv.length ? ` data-actions="${mv.join(" ")}"` : "";
						return `<span class="action-link furniture-link" data-ftype="${m.object_type || "furniture"}" data-action="${mc.action}"${cmdAttr(mc)} data-target="${escAttr(mc.target)}"${pieceAttr(m, mc)}${mActions} title="${escAttr(mc.title)}">${mn}</span>${tail}`;
					})
					.join(", ");
				return `<span class="action-link furniture-link furn-group" data-ftype="${f.object_type || "furniture"}" data-expand="1" role="button" tabindex="0" aria-expanded="false" title="Show all ${qty}">${label}</span>${stateTag}<span class="furn-members" hidden>${rows}</span>${attached}`;
			}
			return `<span class="action-link furniture-link" data-ftype="${f.object_type || "furniture"}" data-action="${click.action}"${cmdAttr(click)} data-target="${escAttr(click.target)}"${pieceAttr(f, click)}${actionsAttr}${morphAttr} title="${escAttr(click.title)}">${label}</span>${stateTag}${attached}`;
		});
		// A busy room sections itself by what the pieces ARE — see sectionFurniture.
		// The section labels replace the single `Furniture:` label rather than
		// joining it: labelling the remainder "Furniture" under a heading that
		// already said Furniture is what made the first draft of this unreadable.
		//
		// Nothing about a link changes between the two shapes, so targeting, tints,
		// the smart bar and the morph attribute are identical either way — this
		// decides only which line a piece is printed on. Most rooms hold four
		// things and take the flat branch, which is the intended common answer.
		//
		// The grid children are emitted with NO whitespace between them on purpose:
		// #area-content is `white-space: pre-wrap`, and a newline between two grid
		// items is a text node that becomes a THIRD grid item and shunts the whole
		// row a column to the right.
		// At the bottom rung the section grid is the wrong shape twice over: the
		// `.room-furn-secs` CSS grid never lays out in the log, so every heading
		// runs straight into the previous section's last piece ("…Convection
		// UnitStorage:…"), and the whole point of that rung is less to read. A
		// logged player gets the one flat `Furniture:` line.
		const sections = loggedPanelsSync(player)
			? null
			: sectionFurniture(standing, { rowOf: (g) => g.f });
		if (sections) {
			const linkOf = new Map(standing.map((g, i) => [g, furnitureLinks[i]]));
			const rows = sections.map(({ group, items }) => {
				const links = items.map((g) => linkOf.get(g)).join(", ");
				return `<span class="furniture-label">${group}:</span><span class="furn-sec-items">${links}</span>`;
			});
			desc += `<div class="room-furn-secs">${rows.join("")}</div>`;
		} else {
			desc += `\n<span class="furniture-label">Furniture:</span> ${furnitureLinks.join(", ")}`;
		}
	}
	if (furniturePanel?.html) desc += `\n${furniturePanel.html}`;
	if (!isDark) {
		if (zoneGens.length) {
			const genLinks = zoneGens.map(
				(g) =>
					`<span class="furniture-link" data-ftype="junction_box">${titleCaseName(g.name) || "Junction Box"}</span> <span class="text-dim">(${g.status})</span>`,
			);
			desc += `\n<span class="furniture-label">Installed:</span> ${genLinks.join(", ")}`;
		}
		// Vehicles left on this tile, any kind, from the RAM index (vehicle-access.js).
		const parked = parkedLine(zone.id, player);
		if (parked) desc += `\n${parked}`;
	}
	// NO `Windows:` ROW. A window became a property of the room rather than a thing
	// standing in it, and a labelled row listing it read as inventory — a rentable
	// flat announcing "Windows: The Window" above its furniture. The window is still
	// there and `look through <window>` still works; the room simply stops itemising
	// its own architecture. The dark-room prose (~line 849) still mentions windows as
	// an aside, which is the register they belong in.

	if (others.length) {
		// A sleeper reads as one. `sleepingBodies` below is the OFFLINE list (a DB
		// query on offline_sleeping), so without this an online sleeper — dreaming
		// or not — stood in the room looking wide awake, and nothing in the room
		// description hinted that they were lootable.
		const playerLinks = others.map((p) => {
			// ⚠ `data-target` and the title stay the REAL handle, always. The label
			// is the only thing a trip is allowed to change: somebody else's night
			// is not your hallucination, and a player who could not be examined,
			// attacked or traded with because a third party took something would be
			// a griefing tool rather than a drug effect.
			const seen = p._seenAs || p.handle;
			const morphFrom = p._morphFrom || (p._seenAs ? p.handle : null);
			const morphAttr = morphFrom ? ` data-morph="${escAttr(morphFrom)}"` : "";
			const tell = bodyTell(p, zone.id) ? ` <span class="text-dim">(${bodyTell(p, zone.id)})</span>` : '';
			return `<span class="action-link player-link" data-action="examine" data-target="${escAttr(p.handle)}"${morphAttr} title="Look at ${escAttr(p.handle)}">${seen}${tell}</span>`;
		});
		desc += `\n<span class="players-label">Also here:</span> ${playerLinks.join(", ")}`;
	}
	if (sleepingBodies.length) {
		const bodyLinks = sleepingBodies.map(
			(p) =>
				`<span class="action-link player-link" data-action="examine" data-target="${escAttr(p.handle)}" title="Look at ${escAttr(p.handle)}">${p.handle} <span class="text-dim">(sleeping)</span></span>`,
		);
		desc += `\n<span class="players-label">Sleeping here:</span> ${bodyLinks.join(", ")}`;
	}
	if (npcs.length || phantomPeople.length) {
		if (isDark) {
			const figures = npcs.map((n) => _vaguePresence(n));
			desc += `\n<span class="npcs-label">Nearby:</span> <span style="color:var(--text-dim);font-style:italic">${figures.join(", ")}</span>`;
		} else {
			const npcLink = (n) => {
				const postureTag = n._ai?.homeSleeping
					? ` <span class="text-dim">(sleeping)</span>`
					: n.posture === 'lying'
						? ` <span class="text-dim">(lying down)</span>`
						: '';
				// The LABEL is what this viewer sees (a psychedelic may have made this
				// person into something else); the target stays the real name, so a
				// click reaches them however your eyes are behaving.
				// `_morphFrom` is the comedown (see the furniture branch). The talk
				// target below stays `_realName || name` — never the fading one.
				const morphSource = n._morphFrom || n._realName;
				const morphAttr = morphSource ? ` data-morph="${escAttr(morphSource)}"` : "";
				return `<span class="action-link npc-link" data-action="talk" data-target="${escAttr(n._realName || n.name)}"${morphAttr} title="Talk to ${escAttr(n.name)}">${n.name}</span>${postureTag}`;
			};
			// A phantom person wears the exact same markup as a real NPC — the
			// only "tell" is that talking to it or touching it doesn't behave.
			const phantomLink = (p) =>
				`<span class="action-link npc-link" data-action="talk" data-target="${escAttr(p.name)}" title="Talk to ${escAttr(p.name)}">${p.name}</span>`;
			// Vendors get their own section — but covert/trust-gated dealers stay
			// camouflaged among the regular NPCs so their storefront isn't outed.
			//
			// The section is a statement about whether you can BUY, not about who the
			// person is — which is why the covert dealer is excluded from it. So it
			// asks the clock too: a vendor who is off-shift, or who hasn't walked into
			// their own shop yet, lists as an ordinary NPC. Listing them under
			// "Vendors here:" at 3am was the room making a promise the shop code then
			// refused, and it hid the whole shift system from the player — you learned
			// a shopkeeper's hours by being turned away rather than by looking.
			// `isVendorClosed` is the same predicate the trade path itself uses, so the
			// two can't disagree, and it's clock-only + in-memory (no query).
			const isVendor = (n) =>
				!n.flags?.trust_flag &&
				((Array.isArray(n.vendor_inventory) && n.vendor_inventory.length > 0) ||
					n.flags?.personality === 'vendor') &&
				!isVendorClosed(n);
			// An ANIMAL is not somebody you talk to, and listing one under "NPCs
			// here:" behind a `talk` link is the room offering the one verb that
			// will do nothing. So it gets its own row, its name opens `examine`,
			// and the affordance that actually exists — `pet` — is written next to
			// it rather than left to be guessed at.
			//
			// Flag-driven (`flags.animal`), never a name list: the engine must not
			// know which creatures a given game has in it. The `pet` command's own
			// keyword test honours the same flag, so the row can't promise a verb
			// that then refuses.
			const isAnimalNpc = (n) => n.flags?.animal === true;
			const animalLink = (n) => {
				const target = escAttr(n._realName || n.name);
				return (
					`<span class="action-link npc-link" data-action="examine" data-target="${target}" title="Look at ${escAttr(n.name)}">${n.name}</span>` +
					` <span class="action-link text-dim" data-action="pet" data-target="${target}" title="Pet ${escAttr(n.name)}">(pet)</span>`
				);
			};
			const vendors = npcs.filter(isVendor);
			const animals = npcs.filter((n) => !isVendor(n) && isAnimalNpc(n));
			const regular = npcs.filter((n) => !isVendor(n) && !isAnimalNpc(n));
			const regularLinks = [...regular.map(npcLink), ...phantomPeople.map(phantomLink)];
			if (vendors.length) {
				desc += `\n<span class="vendors-label">Vendors here:</span> ${vendors.map(npcLink).join(", ")}`;
			}
			// Shares the `npcs-label` class deliberately: a brief keeps rows by
			// class (server/engine/room-brief.js VITAL), and an animal in the room
			// is exactly as much news as a person in it.
			if (animals.length) {
				desc += `\n<span class="npcs-label animals-label">Animals here:</span> ${animals.map(animalLink).join(", ")}`;
			}
			if (regularLinks.length) {
				desc += `\n<span class="npcs-label">NPCs here:</span> ${regularLinks.join(", ")}`;
			}
		}
	}
	if (enemies.length || phantomBeasts.length) {
		// A burning or bleeding mob says so here, continuously — the tick's own line
		// is throttled, so without this the state would live only in the scrollback
		// and a player who walked in mid-fire would never know.
		const enemyLinks = enemies.map(
			(e) => {
				const afflictions = mobStatusLabels(e);
				const tail = afflictions.length ? ` <span class="enemy-status">(${afflictions.join(", ").toLowerCase()})</span>` : "";
				return `<span class="action-link enemy-link" data-action="attack" data-target="${escAttr(e.name)}" data-instance-id="${e.instanceId}" title="Attack ${escAttr(e.name)}">${e.name}</span> (${e.hp}/${e.hp_max}HP)${tail}`;
			},
		);
		const phantomBeastLinks = phantomBeasts.map(
			(p) =>
				`<span class="action-link enemy-link" data-action="attack" data-target="${escAttr(p.name)}" title="Attack ${escAttr(p.name)}">${p.name}</span> (${p.hp}/${p.hp_max}HP)`,
		);
		desc += `\n<span class="enemies-label">Hostiles:</span> ${[...enemyLinks, ...phantomBeastLinks].join(", ")}`;
	}
	// Conjured objects sit with the furniture, not the monsters — they read as
	// things that are simply in the room, which is the whole trick.
	if (phantomObjects.length) {
		const objLinks = phantomObjects.map(
			(p) =>
				`<span class="action-link furniture-link" data-action="examine" data-target="${escAttr(p.name)}" title="Examine ${escAttr(p.name)}">${p.name}</span>`,
		);
		desc += `\n<span class="furniture-label">Also here:</span> ${objLinks.join(", ")}`;
	}
	if (corpses.length) {
		const corpseLinks = corpses.map(
			(c) =>
				`<span class="action-link corpse-link" data-action="loot" data-target="${c.id}" data-label="${escAttr(c.name)}" title="Loot ${escAttr(c.name)}">${c.name}</span>`,
		);
		desc += `\n<span class="corpses-label">Corpses:</span> ${corpseLinks.join(", ")}`;
	}
	if (plain.length) {
		const exitLinks = await Promise.all(plain.map(async (p) => {
			const door = doorOnLink(zone.id, p.direction, p.targetId);
			if (door && !door.is_open && door.hp > 0) {
				const dirLabel =
					p.direction.charAt(0).toUpperCase() + p.direction.slice(1);
				const doorName = door.name || "Door";
				const lockAttr = await doorLockAttr(door, player);
				return `<span class="dir-tag">[${dirLabel}]</span> <span class="action-link door-link" data-action="open" data-target="door ${p.direction}"${lockAttr} title="Open ${doorName}">${doorName}</span>${describeDoorForcefield(door)}`;
			}
			const shut = shutTag(p.targetId, player);
			return destLink(p.direction, p.name, "exit-link", shut?.lockAttr) + (shut?.suffix || "");
		}));
		desc += `\n<span class="exits-row"><span class="exits-label">Exits:</span> ${exitLinks.join(", ")}</span>`;
	}
	desc += junctionSignalLine(zone);
	desc += gooseLine(zone);
	desc += skyLine(zone);
	if (buildings.length) {
		const links = await Promise.all(buildings.map(async (b) =>
			destLink(b.direction, b.name, "building-link", shutTag(b.targetId, player)?.lockAttr) +
			await doorSuffix(zone.id, b.direction, b.targetId, player),
		));
		desc += `\n<span class="buildings-row"><span class="buildings-label">Buildings:</span> ${links.join(", ")}</span>`;
	}
	if (rooms.length) {
		const links = await Promise.all(rooms.map(async (r) =>
			destLink(r.direction, r.name, "room-nav-link", shutTag(r.targetId, player)?.lockAttr) +
			await doorSuffix(zone.id, r.direction, r.targetId, player),
		));
		desc += `\n<span class="rooms-row"><span class="rooms-label">Rooms:</span> ${links.join(", ")}</span>`;
	}
	return header + desc + actionable + prose;
}

// Exposed for the regression harness: which pieces the room deliberately does
// NOT name, because something else in the room already reaches them.
export const _test = { subBoxIds };
