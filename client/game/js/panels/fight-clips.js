// Which fight clips a body plays (actor3d.js CLIPS), by what's in its hand and the stance it's fighting in. One table
// for your own body (freelook-view.js selfFightClip) and for other walkers in a fight (windshield.js fighterClip), so
// a bat in berserk looks the same on you as on anyone else. It decides nothing: the server has already.
//
// The weapon comes in as its normal guard's name (paper-doll.js weaponGuard: guardClub, guardPistol ...), or null for
// fists. A bat, a pipe and a flail are all clubs; a shotgun is a rifle; an energy gun or a taser is a pistol.

export const STANCES = ['berserk', 'aggressive', 'normal', 'cautious', 'pacifist'];
const stanceOk = (s) => (STANCES.includes(s) ? s : 'normal');

const FIST_GUARD = { berserk: 'threatBerserk', aggressive: 'threatAgg', normal: 'threat', cautious: 'threatCaut', pacifist: 'threatPacifist' };
// actor3d.js WEAPON_STANCE_CLIPS: guardClub + Berserk, and so on; normal is the plain weapon guard
const SUFFIX = { berserk: 'Berserk', aggressive: 'Agg', normal: '', cautious: 'Caut', pacifist: 'Pacifist' };
const CLASS_OF = { guardClub: 'club', guardKnife: 'knife', guardSword: 'sword', guardPistol: 'pistol', guardRifle: 'rifle' };

// The swings, by weapon class then stance: the signature move first, the plainer ones between.
const ATKS = {
  fists: {
    berserk: ['atkHaymaker', 'atkLunge', 'atkHaymaker', 'atkSwing'],
    aggressive: ['atkCombo', 'atkSwing', 'atkCombo', 'atkJab'],
    normal: ['atkSwing', 'atkJab', 'atkLunge'],
    cautious: ['atkCounter', 'atkJab', 'atkCounter'],
    pacifist: ['atkShove', 'atkJab'],
  },
  // a bat swung flat with both hands, brought down overhand (the baton's), or the butt driven in
  club: {
    berserk: ['atkBatSwing', 'atkBaton', 'atkBatSwing'],
    aggressive: ['atkBatSwing', 'atkBaton'],
    normal: ['atkBaton', 'atkBatSwing'],
    cautious: ['atkBatPoke', 'atkBatSwing', 'atkBatPoke'],
    pacifist: ['atkBatPoke'],
  },
  knife: {
    berserk: ['atkStabOver', 'atkStab', 'atkStabOver'],
    aggressive: ['atkStab', 'atkSlash', 'atkStab'],
    normal: ['atkSlash', 'atkStab'],
    cautious: ['atkSlash'],
    pacifist: ['atkSlash', 'atkShove'],
  },
  sword: {
    berserk: ['atkCleave', 'atkCut', 'atkCleave'],
    aggressive: ['atkCut', 'atkThrust', 'atkCut'],
    normal: ['atkCut', 'atkThrust'],
    cautious: ['atkThrust'],
    pacifist: ['atkThrust', 'atkShove'],
  },
  pistol: {
    berserk: ['atkShootRapid', 'atkPistolWhip', 'atkShootRapid'],
    aggressive: ['atkShootRapid', 'atkShoot'],
    normal: ['atkShoot'],
    cautious: ['atkShootAimed'],
    pacifist: ['atkShootAimed', 'atkPistolWhip'],
  },
  rifle: {
    berserk: ['atkRifleBurst', 'atkButtStroke', 'atkRifleBurst'],
    aggressive: ['atkRifleBurst', 'atkRifleShot'],
    normal: ['atkRifleShot'],
    cautious: ['atkRifleShot'],
    pacifist: ['atkRifleShot', 'atkButtStroke'],
  },
};

export const weaponClassOf = (weapon) => CLASS_OF[weapon] || 'fists';
// Down on one knee with a gun (`low`: crouched, or fighting cautiously: kneelsToShoot): the guard and the shots have a
// kneeling clip each (actor3d.js kneelShots), and a gun's close-in blows (the whip, the butt) are left out, since
// they're thrown standing.
const KNEEL = { guardPistol: 'guardPistolKneel', guardRifle: 'guardRifleKneel', atkShoot: 'atkShootKneel', atkShootRapid: 'atkShootRapidKneel',
  atkShootAimed: 'atkShootAimedKneel', atkRifleShot: 'atkRifleShotKneel', atkRifleBurst: 'atkRifleBurstKneel' };
const kneels = (weapon) => weapon === 'guardPistol' || weapon === 'guardRifle';
// whether somebody else fighting with a gun is drawn kneeling: the cautious stance takes a knee
export const kneelsToShoot = (stance, weapon) => kneels(weapon) && stanceOk(stance) === 'cautious';
// The guard to stand in. `has(name)` says whether a clip exists, so an unknown weapon falls back to the fists.
export function fightGuard(stance, weapon, has = () => true, low = false) {
  if (low && kneels(weapon) && has(KNEEL[weapon])) return KNEEL[weapon];
  const s = stanceOk(stance);
  if (weapon && CLASS_OF[weapon]) { const g = weapon + SUFFIX[s]; return has(g) ? g : weapon; }
  if (weapon && has(weapon)) return weapon;
  return FIST_GUARD[s];
}
// The n-th swing of a fight: the stance's list for that weapon, round and round.
export function fightAttack(stance, weapon, n, low = false) {
  let list = ATKS[weaponClassOf(weapon)][stanceOk(stance)];
  if (low && kneels(weapon)) { const shots = list.filter((c) => KNEEL[c]); list = (shots.length ? shots : list).map((c) => KNEEL[c] || c); }
  return list[((n % list.length) + list.length) % list.length];
}
