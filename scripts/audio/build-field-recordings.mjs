// FIELD RECORDINGS: the CC0 weather, sea, bird, cat and crowd recordings SIREN plays as `sample` layers.
//
//   node scripts/audio/build-field-recordings.mjs --fetch   download the originals (checks each is CC0)
//   node scripts/audio/build-field-recordings.mjs           build content/audio_samples + the table
//   ... --only a,b                                          fetch or build just those keys; the rest stay as they are
//
// Every source is a Freesound sound under CC0 1.0. `--fetch` reads each sound's page and refuses one
// whose licence isn't CC0, then saves Freesound's HQ preview MP3 into .cache/field-recordings/ (not in
// git). The build turns each into what the game ships:
//
//   bed    a seamless loop. The steadiest `len` seconds of the recording (lowest swing in its short-term
//          level), crossfaded end into start, then written CYCLICALLY EXTENDED: a little of the loop's
//          end before it and a little of its start after it. An MP3 decoder may add up to ~60 ms of
//          delay at the front, and browsers don't agree on it; with the loop padded on both sides, a
//          shift moves both loop points together and the seam stays seamless whatever the decoder did.
//          `at` (seconds) takes the loop from the stretch starting there instead.
//   calls  the separate calls in a recording, found from its level, each a slice [start, length] of
//          one file with a gap between, so a bird is one fetch and one row, not eight. `cuts`
//          ([[start, length]] in the recording's seconds) gives them instead, each faded out.
//   shot   one sound, trimmed to its level and faded out.
//   horn   its short presses as slices (`cuts`), and `hold`, a blast that can be held for any length: the attack as it
//          was recorded out of its steady part (loop points where the wave matches itself, crossfaded).
//   engine a vehicle's engine as loops at several revs (engine-loops.mjs), each one steady note, and its start as a slice
//          (`cuts`). `revs` in the table is [loop start, loop end, firing Hz, LUFS], lowest first.
//
// Everything comes out mono, 22,050 Hz, 48 kbps MP3, levelled (beds to an RMS, calls and shots to a
// peak). `snes_bits: 0`, so the sampler plays it as it is. Slices and loop points are measured by
// decoding the MP3 that was written, so they're in the decoded file's own time.
//
// It also writes client/shared/field-recordings.js, the table cues read (id, loop points, slices), so
// nothing has to fetch a row to know how to play one.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { kWeight, blocks, lufs, momentaryMax } from './loudness-lib.mjs';
import { engineLoops } from './engine-loops.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const CACHE = join(ROOT, '.cache/field-recordings');
const RATE = 22050, KBPS = 48;

// key, Freesound user and id, what it becomes. `len` and `pad` are seconds.
export const SOURCES = [
  // weather
  { key: 'rain_light',   user: 'soundrecorder7', id: 167034, title: 'Light Rain', kind: 'bed', len: 18, rms: -24 },
  { key: 'rain_heavy',   user: 'jmbphilmes', id: 200272, title: 'Rain heavy 2 (rural)', kind: 'bed', len: 22, rms: -20, tame: true },
  { key: 'rain_indoor',  user: 'samesamesame', id: 242889, title: 'Rain from Indoors - Perfect loop', kind: 'bed', len: 20, rms: -24 },
  { key: 'rain_thunder', user: 'FlatHill', id: 237729, title: 'Rain and Thunder 4', kind: 'bed', len: 30, rms: -21, steady: false },
  { key: 'thunder_a',    user: 'lennyboy', id: 244053, title: 'Thunder.ogg', kind: 'shot', max: 9 },
  { key: 'thunder_b',    user: 'netaj', id: 193170, title: 'thunder', kind: 'shot', max: 6 },
  { key: 'thunder_c',    user: 'hifijohn', id: 254142, title: 'thunder!', kind: 'shot', max: 10 },
  { key: 'thunder_d',    user: 'hifijohn', id: 404842, title: 'thunder', kind: 'shot', max: 10 },
  { key: 'thunder_e',    user: 'DaniloSFX', id: 672776, title: 'Thunder Clap', kind: 'shot', max: 10 },
  { key: 'thunder_f',    user: 'roboroo', id: 436794, title: 'Thunder Clap2', kind: 'shot', max: 5 },
  { key: 'thunder_g',    user: 'roboroo', id: 436790, title: 'Thunder Clap', kind: 'shot', max: 6 },
  { key: 'thunder_far_a', user: 'Pingel', id: 2689, title: 'th_loud.wav', kind: 'shot', max: 10 },
  { key: 'thunder_far_b', user: 'BeatArchive', id: 417330, title: 'Thunder short intro', kind: 'shot', max: 10 },
  { key: 'wind',         user: 'nithala', id: 525292, title: 'wind.wav', kind: 'bed', len: 22, rms: -23 },
  { key: 'blizzard',     user: 'cobratronik', id: 117136, title: 'Wind__Artic__Cold.wav', kind: 'bed', len: 24, rms: -21 },
  { key: 'hail',         user: 'MLaudio', id: 521375, title: 'hail_rain.wav', kind: 'bed', len: 14, rms: -22 },
  // wind by strength: a breeze, the gusts, a hard wind and a gale, and the gusts as one-shots
  { key: 'wind_breeze', user: 'FunWithSound', id: 390740, title: 'Wind 2.mp3', kind: 'bed', len: 20, rms: -26, tame: true },
  { key: 'leaves', user: 'Anya_Media', id: 523389, title: 'Forest, close up of trees rustling in the wind.wav', kind: 'bed', len: 20, rms: -26 },
  { key: 'wind_gusty', user: 'BudJillett', id: 109485, title: 'Wind-Gusts-late-autumn.wav', kind: 'bed', len: 24, rms: -23, steady: false, tame: true },
  { key: 'wind_strong', user: 'DBlover', id: 405601, title: 'Howling Wind Ambience', kind: 'bed', len: 24, rms: -21 },
  { key: 'wind_gale', user: 'LanDub', id: 181935, title: 'Gale Wind.wav', kind: 'bed', len: 24, rms: -19, steady: false },
  { key: 'gusts', user: 'SamsterBirdies', id: 565140, title: 'Heavy gusts of wind', kind: 'calls', n: 4, max: 4, gap: 0.4 },
  // more rain
  { key: 'rain_drizzle', user: 'FenrirFangs', id: 231687, title: 'rain 1.wav', kind: 'bed', len: 20, rms: -26, tame: true },
  { key: 'rain_street', user: 'BonnyOrbit', id: 380651, title: 'Light rain on street.wav', kind: 'bed', len: 20, rms: -24 },
  { key: 'rain_awning', user: '1888software', id: 554577, title: 'rain-on-canvas-awning.wav', kind: 'bed', len: 18, rms: -24 },
  { key: 'rain_yards', user: 'conleec', id: 149240, title: 'AMB_Ext_Rain_Residential_002.wav', kind: 'bed', len: 22, rms: -22, tame: true },
  { key: 'rain_windy', user: 'Syphon64', id: 135162, title: 'Hard Rain Strong Winds', kind: 'bed', len: 24, rms: -20, steady: false },
  { key: 'wet_traffic', user: 'Pfannkuchn', id: 258163, title: 'Passing cars on wet cobblestone street, light rain, city', kind: 'bed', len: 24, rms: -25, steady: false },
  // the streets and the city
  { key: 'street_quiet', user: 'Oper8', id: 241135, title: 'Small quiet street ambience', kind: 'bed', len: 24, rms: -27 },
  { key: 'street_people', user: 'WhiteNoiseSleeper', id: 725605, title: 'People Ambience In The Old Town', kind: 'bed', len: 24, rms: -26, tame: true },
  { key: 'city_day', user: 'davidco80', id: 164213, title: 'Morning Ambience city', kind: 'bed', len: 26, rms: -25 },
  { key: 'city_night', user: 'Soundkrampf', id: 237329, title: 'Night city atmosphere', kind: 'bed', len: 26, rms: -27 },
  { key: 'city_roof', user: 'Dr. Macak', id: 252690, title: 'NightCity-1.wav', kind: 'bed', len: 26, rms: -26 },
  // the morning: the dawn chorus over the first cars, and a market putting its stalls up
  { key: 'city_dawn', user: 'Refrain', id: 267448, title: 'Dawn in the city (Olivais Sul), Lisbon.wav', kind: 'bed', len: 26, rms: -27 },
  { key: 'city_morning', user: 'Kinoton', id: 420630, title: 'Morning City Bird Atmosphere', kind: 'bed', len: 26, rms: -26 },
  { key: 'market_setup', user: 'civic6', id: 452858, title: 'City sound - early saturday morning, setting up a farmers market', kind: 'bed', len: 26, rms: -27, steady: false, tame: true },
  // the day: a busy street from a balcony, and the pavement on one
  { key: 'city_busy', user: 'HarmonicMess', id: 825862, title: 'Busy Street No People - Turin', kind: 'bed', len: 26, rms: -25 },
  { key: 'street_busy', user: 'Federico_Casazza', id: 538952, title: 'Moderate Busy Street', kind: 'bed', len: 26, rms: -25 },
  // the sea
  { key: 'surf_beach',   user: 'szegvari', id: 530699, title: 'Water wave Beach Field-recording 200815_0036.wav', kind: 'bed', len: 18, rms: -21, steady: false },
  { key: 'surf_rocks',   user: 'amholma', id: 376801, title: 'Crashing Waves into Rocks 2', kind: 'bed', len: 28, rms: -20, steady: false },
  { key: 'harbour_lap',  user: 'DangerLaef', id: 692542, title: 'Water_Lapping_Windy_Day_Gore_Creek_2.wav', kind: 'bed', len: 18, rms: -23 },
  { key: 'ocean',        user: 'Noted451', id: 531015, title: 'Ocean Waves.wav', kind: 'bed', len: 28, rms: -21, steady: false, tame: true },
  // the rest of the surf ladder (field-audio.js SURF_LADDER): a glassy sea to a storm, and the quay's slap
  { key: 'lap_soft',     user: 'plantmonkey', id: 459813, title: 'Waves on a sand bar', kind: 'bed', len: 20, rms: -28 },
  { key: 'wavelets',     user: 'Profispiesser', id: 550915, title: 'BGSaSc Water Beach Ocean Waves Constant Splashing Rocks Many Small Waves Greece 16', kind: 'bed', len: 22, rms: -24 },
  { key: 'surf_heavy',   user: 'odilonmarcenaro', id: 121100, title: 'Heavy surf underneath pier.wav', kind: 'bed', len: 28, rms: -19, steady: false },
  { key: 'surf_storm',   user: 'chris_dagorne', id: 426076, title: 'Storm waves breaking on sandy beach in Bournemouth - clean recording', kind: 'bed', len: 30, rms: -18, steady: false },
  { key: 'quay_slap',    user: 'schneidi67', id: 395802, title: 'Hafenkante plätschern.wav', kind: 'bed', len: 20, rms: -23 },
  // single breaks (field-audio.js SURF_CRASH): a medium wave, a big one, a storm's. Continuous surf has no gaps for
  // `calls` to find, so each is a hand cut from the onset of a sharp rise in the smoothed level (12-17 dB for the
  // first two, 4.5-7 dB in the storm's steady roar), the strongest at least 4 s apart
  { key: 'crash_small',  user: 'uniuniversal', id: 620213, title: 'Waves_Crashing_Rocks_IT.wav', kind: 'calls', cuts: [[2.3, 3.5], [49.05, 3.5], [78.1, 3.5], [96.45, 3.5], [167.4, 3.5], [189.05, 3.5]] },
  { key: 'crash_big',    user: 'felix.blume', id: 411509, title: 'Waves crashing on the rocks in Veracruz', kind: 'calls', cuts: [[48.7, 4.5], [271.45, 4.5], [374.95, 4.5], [381.55, 4.5], [428.5, 4.5], [445.4, 4.5]] },
  { key: 'crash_storm',  user: 'ra_gun', id: 82271, title: 'Wind-sea 04-091007.wav', kind: 'calls', cuts: [[2.85, 5.5], [19.3, 5.5], [32.25, 5.5], [51.15, 5.5], [61.55, 5.5]] },
  // birds
  { key: 'goose',        user: 'Kinoton', id: 423346, title: 'Canada Geese Honks', kind: 'calls', n: 10, max: 1.6 },
  { key: 'goose_chatter', user: 'qubodup', id: 859152, title: 'Canada Goose Chatter', kind: 'calls', n: 6, max: 2.4 },
  { key: 'gull_single',  user: 'steaq', id: 263786, title: 'Seagull single call', kind: 'calls', n: 1, max: 1.5 },
  { key: 'gull',         user: 'nigelcoop', id: 73497, title: 'Gull.wav', kind: 'calls', n: 6, max: 2.5 },
  { key: 'gull_trill',   user: 'nigelcoop', id: 75195, title: 'Seagull trill and whine.wav', kind: 'calls', n: 3, max: 2 },
  { key: 'gulls',        user: 'Lydmakeren', id: 510917, title: 'Seagulls_short.wav', kind: 'calls', n: 8, max: 2.5 },
  { key: 'pigeon',       user: 'Fsu2001', id: 795558, title: 'Pigeon cooing', kind: 'calls', n: 8, max: 2.6, gap: 0.25 },
  { key: 'sparrow',      user: 'straget', id: 404663, title: 'House sparrow.wav', kind: 'calls', n: 10, max: 2.5, gap: 0.08 },
  { key: 'robin',        user: 'Andrew.soundscape', id: 671058, title: 'robin song', kind: 'calls', n: 8, max: 3.2, gap: 0.3 },
  { key: 'hawk',         user: 'craigsmith', id: 479610, title: 'R30-34-Red Tailed Hawk.wav', kind: 'calls', n: 5, max: 2.6 },
  { key: 'vulture',      user: 'AntumDeluge', id: 188041, title: 'Vulture', kind: 'calls', n: 2, max: 1.2 },
  // the Meltwater's pond (docs/systems-fauna.md): the heron, the mallards and the frogs
  { key: 'heron',        user: 'Aenimamusica', id: 834209, title: 'Heron', kind: 'calls', n: 3, max: 1.6 },
  { key: 'duck',         user: 'WavJunction.com', id: 456770, title: 'Mallard Duck Quack Flying Away.wav', kind: 'calls', n: 8, max: 1.4, gap: 0.12 },
  { key: 'duck_b',       user: 'gibarroule', id: 365133, title: 'Duck Quack', kind: 'calls', n: 6, max: 1.4, gap: 0.12 },
  { key: 'frogs',        user: 'Danjocross', id: 387868, title: 'Frogs Toads April 10 2017.wav', kind: 'bed', len: 22, rms: -25 },
  { key: 'frog',         user: 'Sandermotions', id: 278868, title: 'Nature sounds frog 1.WAV', kind: 'calls', n: 5, max: 1.5 },
  // cats (docs/proposals/pets.md): what a pet cat says and does, played by client/game/js/panels/room-cat-sound.js
  // meows: hello, asking, hungry, cross, and the yowl
  // a clone hall's vats: bubbles rising through growth medium, and the tank's steady bubbling under them
  { key: 'bubbles', user: 'calebrankin', id: 529383, title: 'Bubbles In Water', kind: 'calls', n: 10, max: 2.5 },
  { key: 'tank_bubbling', user: '7778', id: 197805, title: 'Indoor Nice Fish Tank Ambiance..wav', kind: 'bed', len: 24, rms: -27 },
  // the pipe into the vat (client/game/js/panels/pipe-slide.js): the water round you, the falls' wind, the steel
  // you're thrown against, the goo, the splash and what you hear under it
  { key: 'pipe_water', user: 'eardeer', id: 443868, title: 'water_running_pipe_loop.wav', kind: 'bed', len: 22, rms: -22 },
  { key: 'pipe_flow', user: 'JackRabbott', id: 700254, title: 'Water Pipe Flow 210914-006.wav', kind: 'bed', len: 24, rms: -23 },
  { key: 'wind_tunnel', user: 'Electroviolence', id: 234537, title: 'Wind Tunnel', kind: 'bed', len: 30, rms: -21 },
  { key: 'underwater', user: 'Fission9', id: 504641, title: 'Underwater Ambience', kind: 'bed', len: 30, rms: -24 },
  { key: 'pipe_thud', user: 'kyles', id: 455808, title: 'metal pipe or sign sheet hit thud soft resonate.flac', kind: 'calls', n: 8, max: 2.5 },
  { key: 'pipe_bang', user: 'DanJFilms', id: 687242, title: 'Multiple Pipe Banging Metal Hit Sound Effects', kind: 'calls', n: 8, max: 2 },
  // the slaps run into each other, so each is a hand cut from its onset (a 9 dB rise in 0.1 s)
  { key: 'slime_slap', user: 'greenlinker', id: 794272, title: 'Slime slapping', kind: 'calls', cuts: [[0.8, 0.45], [1.68, 0.45], [2.68, 0.45], [3.7, 0.45], [4.62, 0.45], [6.06, 0.45], [8.36, 0.45], [13.82, 0.45], [16.4, 0.45], [17.36, 0.45]] },
  { key: 'splash_big', user: 'felix.blume', id: 434978, title: 'Water Splash', kind: 'shot', max: 4 },
  { key: 'dive_under', user: 'gyzhor', id: 67882, title: 'dive_mixdown.wav', kind: 'shot', max: 9 },
  { key: 'cat_meow',        user: 'tuberatanka', id: 110011, title: 'cat meow', kind: 'calls', n: 6, max: 1.6 },
  { key: 'cat_meow_small',  user: 'PolterKaist', id: 795848, title: 'Small Cat Meow', kind: 'calls', n: 4, max: 1.4 },
  { key: 'cat_meow_short',  user: 'skymary', id: 412017, title: 'cat meow short', kind: 'calls', n: 4, max: 1.2 },
  { key: 'cat_meow_high',   user: 'megrez7274', id: 508686, title: 'SND_CatHighMeows.wav', kind: 'calls', n: 6, max: 1.6 },
  { key: 'cat_meow_beg',    user: 'Lukey1028', id: 732521, title: 'Begging Meow', kind: 'calls', n: 5, max: 2 },
  { key: 'cat_meow_hungry', user: '%C3%91ado', id: 843100, title: 'Hungry cat meowing for food', kind: 'calls', n: 8, max: 2 },
  { key: 'cat_meow_old',    user: 'FreqWincy', id: 724090, title: 'Coco meow 17 year old cat', kind: 'calls', n: 5, max: 2 },
  { key: 'cat_meow_cross',  user: 'steprock', id: 845517, title: 'cat-meow-annoyed', kind: 'calls', n: 4, max: 1.8 },
  { key: 'cat_meow_grumpy', user: 'OwenKlash', id: 851329, title: 'grumpy cat meows', kind: 'calls', n: 6, max: 2 },
  { key: 'cat_yowl',        user: 'tcurless', id: 826683, title: 'Siamese Cat Yowls', kind: 'calls', n: 4, max: 3 },
  { key: 'cat_yowl_tom',    user: 'olivierklein', id: 815301, title: 'Cat yowling - distant then close-up - Russian Blue cat, male', kind: 'calls', n: 4, max: 3 },
  // purrs
  { key: 'cat_purr',        user: 'RazzleDizzle', id: 575933, title: 'Cat Purr', kind: 'calls', n: 4, max: 1.6 },
  { key: 'cat_purr_tom',    user: 'TheKingOfGeeks360', id: 807969, title: 'House Cats - Tom Cat, Purr', kind: 'bed', len: 10, rms: -26 },
  { key: 'cat_purr_petted', user: 'ValentinPetiteau', id: 627748, title: 'Petting a cat - purring', kind: 'bed', len: 12, rms: -26 },
  { key: 'cat_purr_soft',   user: 'sokworks', id: 866537, title: 'Gentle Purring', kind: 'bed', len: 12, rms: -28 },
  // trills, chirps and the chatter at birds
  { key: 'cat_trill',       user: 'CatPhony', id: 850104, title: 'Cat trills shortly (calm/quiet)', kind: 'calls', n: 6, max: 1.2 },
  { key: 'cat_trill_b',     user: 'jsbarrett', id: 200336, title: 'Cat trilling', kind: 'calls', n: 6, max: 1.4 },
  { key: 'cat_trill_c',     user: 'MBPL', id: 668825, title: 'Cat trill 4', kind: 'calls', n: 3, max: 1.4 },
  { key: 'cat_chirp',       user: 'yahsay', id: 842520, title: 'Cat Chirping', kind: 'calls', n: 6, max: 1.6 },
  { key: 'cat_chirp_b',     user: 'Tyler31898', id: 634174, title: 'Cat Chirps.wav', kind: 'calls', n: 6, max: 1 },
  { key: 'cat_chatter',     user: 'CatPhony', id: 850103, title: 'Chatter and Trill', kind: 'calls', n: 4, max: 2.5 },
  { key: 'cat_chatter_b',   user: 'CatPhony', id: 844717, title: 'Chatter and Purr', kind: 'calls', n: 4, max: 2.5 },
  // hisses and growls
  { key: 'cat_hiss',        user: 'aunrea', id: 485952, title: 'Cat Hissing', kind: 'calls', n: 4, max: 2 },
  { key: 'cat_hiss_b',      user: 'Zabuhailo', id: 146963, title: 'catHisses1.wav', kind: 'calls', n: 4, max: 2 },
  { key: 'cat_growl',       user: 'Islabonita', id: 471059, title: 'Cat_growl.wav', kind: 'calls', n: 4, max: 4 },
  { key: 'cat_growl_hiss',  user: 'Wrenasmir', id: 455495, title: 'Cat Growl into Hiss.aif', kind: 'calls', n: 2, max: 4 },
  // eating, drinking, grooming, sleeping
  { key: 'cat_eat_dry',     user: 'piermic', id: 323043, title: 'My cat Athos while eating dry food', kind: 'bed', len: 10, rms: -27, steady: false },
  { key: 'cat_eat_wet',     user: 'Valerie-Vivegnis', id: 865410, title: '26.07.27- Cat purring and eating wet food', kind: 'bed', len: 10, rms: -27, steady: false },
  { key: 'cat_drink',       user: 'Valerie-Vivegnis', id: 865411, title: '26.07.27- Cat drinking water', kind: 'bed', len: 8, rms: -27 },
  { key: 'cat_lap',         user: 'martian', id: 180275, title: 'cat bowl lapping milk.wav', kind: 'bed', len: 8, rms: -27 },
  { key: 'cat_groom',       user: 'Sadiquecat', id: 844503, title: 'Pearl the cat cleaning herself', kind: 'bed', len: 10, rms: -29, steady: false },
  { key: 'cat_snore',       user: 'CatPhony', id: 844716, title: 'Snoring Cat', kind: 'bed', len: 10, rms: -29 },
  // claws, the tray, the floor
  { key: 'cat_scratch',     user: 'Samantha_Dolman', id: 490730, title: 'Cat Scratching A Post', kind: 'calls', n: 4, max: 3 },
  { key: 'cat_scratch_floor', user: '16FPanskaRollerova_Adriena', id: 498842, title: 'cat_scratching_wooden_floor.wav', kind: 'calls', n: 4, max: 2.5 },
  { key: 'cat_litter',      user: 'vcspran', id: 344584, title: 'Cat_Scraping_Litterbox.wav', kind: 'calls', n: 5, max: 2 },
  { key: 'cat_jump',        user: '16GPanskaZlochova_Eliska', id: 496278, title: '3_Cat, jump.wav', kind: 'calls', n: 3, max: 1.2 },
  { key: 'cat_land',        user: 'superEGsonic', id: 803297, title: 'cat_land_floor', kind: 'calls', n: 3, max: 0.8 },
  { key: 'cat_zoomies',     user: 'qubodup', id: 855106, title: 'Cat Zoomies', kind: 'calls', n: 6, max: 2 },
  // more voices, so each cat can have its own (room-cat-sound.js catVoice): adults, kittens, a yowl, hisses, purrs
  { key: 'cat_meow_plain',  user: 'Countrygirls13', id: 763906, title: 'Cat_Meow', kind: 'calls', n: 4, max: 1.6 },
  { key: 'cat_meow_new',    user: 'steffcaffrey', id: 479272, title: 'New Cat Meow 1', kind: 'calls', n: 4, max: 1.6 },
  { key: 'cat_meow_ask',    user: 'sokworks', id: 866535, title: 'Meow (Request)', kind: 'calls', n: 4, max: 1.8 },
  { key: 'cat_meow_callie', user: 'erihamster', id: 123146, title: 'My Cat, Callie, Meowing.wav', kind: 'calls', n: 6, max: 1.8 },
  { key: 'cat_meow_polite', user: 'HECKFRICKER', id: 669532, title: 'Cat Politely Meowing', kind: 'calls', n: 4, max: 1.6 },
  { key: 'cat_meow_pearl',  user: 'Sadiquecat', id: 689324, title: 'Cat meow', kind: 'calls', n: 4, max: 1.6 },
  { key: 'cat_meow_happy',  user: 'alizardguy', id: 668632, title: 'Cat happy meow', kind: 'calls', n: 4, max: 1.4 },
  { key: 'cat_meow_begs',   user: 'gecop', id: 569756, title: 'cat_begging.wav', kind: 'calls', n: 6, max: 1.8 },
  { key: 'cat_meow_call',   user: 'mudflea2', id: 708180, title: 'A cat calling.', kind: 'calls', n: 5, max: 2 },
  { key: 'cat_meow_food',   user: 'SpinOpel', id: 757357, title: 'The cat asks for food - 2', kind: 'calls', n: 5, max: 1.8 },
  { key: 'cat_meow_stray',  user: 'TRP', id: 567293, title: '200412 Cat stray sad meows ms 6am.wav', kind: 'calls', n: 6, max: 2 },
  { key: 'cat_mew_kitten',  user: 'Breviceps', id: 448084, title: 'Cute Kitten Meow', kind: 'calls', n: 4, max: 1 },
  { key: 'cat_mew_kitten_b', user: 'Luke100000', id: 476918, title: 'Kitten meows', kind: 'calls', n: 6, max: 1 },
  { key: 'cat_mew_kitten_c', user: 'barkenov', id: 440697, title: 'Kitten miaowing.wav', kind: 'calls', n: 6, max: 1.2 },
  { key: 'cat_mew_kitten_d', user: 'XxTamisxx', id: 735643, title: 'Kitten mewing / young baby cat meowing', kind: 'calls', n: 6, max: 1.2 },
  { key: 'cat_mew_kitten_e', user: 'lolamadeus', id: 196251, title: 'Kitten Meowing.wav', kind: 'calls', n: 6, max: 1.2 },
  { key: 'cat_yowl_b',      user: 'HenKonen', id: 682082, title: 'Cat Yowl 5.wav', kind: 'calls', n: 3, max: 3 },
  { key: 'cat_chirp_c',     user: 'dreamstobecome', id: 451250, title: 'cat chirp.wav', kind: 'calls', n: 4, max: 1.2 },
  { key: 'cat_hiss_c',      user: 'ken788', id: 386738, title: 'Cat_Hissing.wav', kind: 'calls', n: 4, max: 2 },
  { key: 'cat_hiss_d',      user: 'rickismyname', id: 819958, title: 'Cat hissing', kind: 'calls', n: 4, max: 2 },
  { key: 'cat_purr_b',      user: 'Richard1052', id: 585775, title: 'Cat purr', kind: 'bed', len: 10, rms: -26 },
  { key: 'cat_purr_c',      user: 'lextrack', id: 263778, title: 'Purr of a cat', kind: 'bed', len: 10, rms: -26 },
  { key: 'cat_sneeze',      user: 'toby_spin', id: 877399, title: 'Kitten Sneeze', kind: 'calls', n: 2, max: 1 },
  // the CPhL's and Deadball's crowds. Recordings made at real games can carry PA music, an
  // announcer or a chant of a real club's name, which CC0 doesn't clear, so each is cut by hand
  // (`at`, `cuts`) from stretches measured clear of steady tones and single voices, and listened to
  { key: 'crowd_arena', user: 'SEF7', id: 706497, title: 'Rogers Arena - NHL game atmosphere', kind: 'bed', len: 12, rms: -22, at: 35 },
  { key: 'crowd_park', user: 'bowlingballout', id: 58596, title: 'baseball sounds.mp3', kind: 'bed', len: 12, rms: -22, at: 332 },
  { key: 'crowd_goal', user: 'producerdan', id: 161996, title: 'Hockey - Huge Body Check Hit Into Boards', kind: 'calls', cuts: [[3.9, 8.3]] },
  { key: 'crowd_roar', user: 'FlatHill', id: 324756, title: 'Sports Crowd Various Sounds', kind: 'calls', cuts: [[99.83, 9.9], [151.96, 8.2]] },
  { key: 'crowd_cheer', user: 'FlatHill', id: 324756, title: 'Sports Crowd Various Sounds', kind: 'calls', cuts: [[181.33, 3.8], [100.1, 3.8], [152.2, 3.8]] },
  { key: 'crowd_boo', user: 'TRP', id: 577098, title: 'Crowd, large outrage then booing reaction, hockey game, 2011.wav', kind: 'calls', cuts: [[17, 3.6], [20.6, 3.5], [26.39, 1.49]] },
  { key: 'crowd_boo_park', user: 'bowlingballout', id: 58596, title: 'baseball sounds.mp3', kind: 'calls', cuts: [[391.28, 1.66]] },
  // the intro TV's air raid warning: a real US outdoor warning siren on its monthly test
  { key: 'tornado_siren', user: 'thaighaudio', id: 121532, title: '2010-01-05 Tornado siren test.flac', kind: 'bed', len: 20, rms: -18, steady: false },
  // the studio audience the TV's talk and game shows play (tv.js playCrowd): laughs, oohs, ahhs and boos
  { key: 'studio_laugh_sitcom', user: 'Kinoton', id: 383207, title: 'Sitcom Laughter 9x, Small Audience', kind: 'calls', n: 9, max: 4 },
  { key: 'studio_laugh_genuine', user: 'HowardV', id: 581528, title: 'live audience comedy show genuine laughter_moderate.wav', kind: 'shot', max: 5 },
  { key: 'studio_laugh_small', user: 'cognito perceptu', id: 17121, title: 'small audience laughter.wav', kind: 'shot', max: 4 },
  { key: 'studio_laugh_soft', user: 'FunWithSound', id: 588394, title: 'Laugh Crowd Soft.mp3', kind: 'shot', max: 4 },
  { key: 'studio_laugh_brief', user: 'Nox_Sound', id: 752711, title: 'Voice_Crowd_Small_Expression_Laugh_Stereo', kind: 'shot', max: 3 },
  { key: 'studio_ooh', user: 'CHallSmith', id: 870650, title: 'Group Ooh 1', kind: 'shot', max: 3 },
  { key: 'studio_ooh_aah', user: 'CHallSmith', id: 870652, title: 'Group Ooh Aah', kind: 'shot', max: 4 },
  { key: 'studio_oohs', user: 'noah0189', id: 264499, title: 'Crowd Ooohs and Ahhhs in Excitement', kind: 'shot', max: 4 },
  { key: 'studio_aww', user: 'Nox_Sound', id: 752706, title: 'Voice_Crowd_Small_Expression_Awww_Stereo', kind: 'shot', max: 3 },
  { key: 'studio_boo', user: 'HowardV', id: 264378, title: 'crowd booing', kind: 'shot', max: 4 },
  { key: 'studio_boo_small', user: 'Nox_Sound', id: 752707, title: 'Voice_Crowd_Small_Expression_Boo_Stereo', kind: 'shot', max: 3 },
  { key: 'studio_boo_big', user: 'NeoSpica', id: 504621, title: 'Booing Crowd', kind: 'shot', max: 4 },
  { key: 'studio_clap_small', user: 'Breviceps', id: 462362, title: 'Small applause', kind: 'shot', max: 4 },
  { key: 'studio_clap_medium', user: 'jentlemen', id: 432334, title: 'Medium Crowd Clapping 5', kind: 'shot', max: 4 },
  { key: 'studio_applause', user: 'FynFyn', id: 458535, title: 'Audience Applause/Clapping', kind: 'shot', max: 5 },
  { key: 'studio_applause_cheer', user: 'Riancodgamer', id: 414985, title: 'Audience applause with cheering.wav', kind: 'shot', max: 5 },
  { key: 'studio_cheer', user: 'HowardV', id: 264377, title: 'small crowd cheering', kind: 'shot', max: 4 },
  { key: 'studio_roar', user: 'jonsept', id: 449915, title: 'crowd roar.WAV', kind: 'shot', max: 5 },
  { key: 'studio_roar_big', user: 'benfree', id: 130568, title: 'RoaringCrowd.wav', kind: 'shot', max: 5 },
  // electricity: the Clonejackers' sparking leads (wireSpark) and the shock when one of them lands a hit
  { key: 'spark_weld', user: 'weaveofkev', id: 396240, title: 'Welding_Electric Sparks.wav', kind: 'calls', n: 4, max: 1.2, gap: 0.3 },
  { key: 'spark_arc', user: 'kev_durr', id: 396470, title: 'Electric Sparks.wav', kind: 'shot', max: 2 },
  { key: 'zap_tesla', user: 'el_boss', id: 853286, title: 'Tesla Tower Zap - Electric Zap Short - Game SFX', kind: 'shot', max: 1.5 },
  { key: 'zap_shock', user: 'BigKahuna360', id: 160421, title: 'Electrical Shock (Zap).wav', kind: 'shot', max: 2 },
  { key: 'zap_short', user: 'michael_grinnell', id: 512471, title: 'Electric zap.wav', kind: 'shot', max: 0.5 },
  // a fight's bodies, under the synth's crack (client/shared/combat-sfx.js): what a blow lands on, and the fall
  { key: 'combat_punch', user: 'nicktermer', id: 259544, title: 'punch with splats.wav', kind: 'calls', n: 4, max: 0.6, min: 0.02 },
  { key: 'combat_punch_b', user: 'uEffects', id: 208791, title: 'Punch Sounds', kind: 'calls', n: 6, max: 0.6, min: 0.02 },
  { key: 'combat_blunt', user: 'TheFilmLook', id: 365574, title: 'Blunt Force Trauma (Clean and Juicy)', kind: 'calls', n: 8, max: 0.6, min: 0.02 },
  { key: 'combat_stab', user: 'nicktermer', id: 259542, title: 'stabs.wav', kind: 'calls', n: 8, max: 0.6, min: 0.02 },
  { key: 'combat_slash', user: 'sillygrizzlies', id: 635049, title: 'Flesh Stabs and Slashes 2', kind: 'calls', n: 8, max: 0.6, min: 0.02 },
  { key: 'combat_bone', user: 'ericnorcross81', id: 574752, title: 'Bone Breaks (celery snaps)', kind: 'calls', n: 8, max: 0.5, min: 0.02, gap: 0.06 },
  { key: 'combat_fall', user: 'Project_Trident', id: 128103, title: 'Wooden Floor Body Slams', kind: 'calls', n: 8, max: 1.2, gap: 0.2 },
  // a fight's voices, from whoever is hit (client/shared/combat-sfx.js VOICES): grunts, pain and the last cry
  { key: 'voice_man_grunt', user: 'InfrawaveSound', id: 524558, title: 'Various male grunts.wav', kind: 'calls', n: 12, max: 0.4, min: 0.03 },
  { key: 'voice_man_pain', user: 'rockittt', id: 442288, title: 'male pain sound effects.wav', kind: 'calls', n: 10, max: 0.7, min: 0.1 },
  { key: 'voice_man_death', user: 'unfa', id: 610998, title: 'Medium Male Pain Grunts', kind: 'calls', n: 8, max: 1.2 },
  { key: 'voice_woman_pain', user: 'pseudonymian', id: 573096, title: 'A female voice in agony', kind: 'calls', n: 8, max: 0.85, min: 0.1 },
  { key: 'voice_woman_death', user: 'megmcduffee', id: 393488, title: 'Multiple Female Screams', kind: 'calls', n: 6, max: 2 },
  { key: 'voice_mutant_pain', user: 'LucasDuff', id: 673811, title: 'Creature Reeling From an Attack', kind: 'calls', n: 4, max: 1 },
  { key: 'voice_mutant_groan', user: 'jasonLON', id: 125405, title: 'Monster Groans, Grunts, Slobbers.aif', kind: 'calls', n: 8, max: 1, min: 0.3 },
  { key: 'voice_mutant_death', user: 'qubodup', id: 813270, title: "Creature's Last Breath", kind: 'calls', n: 8, max: 0.8 },
  { key: 'voice_mutant_scream', user: 'scorpion67890', id: 396797, title: 'Mutant Scream', kind: 'shot', max: 1.4 },
  { key: 'voice_beast_yelp', user: 'samueljustice00', id: 157285, title: 'ANIMAL_PUG_DOG_YELP_MOAN_CRY_MONSTER_CREATURE_H4N_NTG3_20120528.wav', kind: 'calls', n: 8, max: 0.5, min: 0.05 },
  { key: 'voice_beast_cry', user: 'jocelynlopez', id: 635114, title: 'dog crying.wav', kind: 'calls', n: 3, max: 1.1 },
  { key: 'voice_vermin_squeak', user: 'Reitanna', id: 217767, title: 'ratty squeaks.wav', kind: 'calls', n: 10, max: 0.35 },
  { key: 'voice_vermin_shriek', user: 'LandeAudio', id: 574107, title: 'Creature - Rat - Vocalizations', kind: 'calls', n: 8, max: 0.7, min: 0.2 },
  // the original Wilhelm scream (Sunset Editorial reel S38-01, released CC0 by Craig Smith from the USC archive), cut
  // by qubodup: a rare death cry, kept rare so it stays a joke
  { key: 'voice_wilhelm', user: 'qubodup', id: 813308, title: 'Wilhelm Scream', kind: 'shot', max: 1.5 },
  // car horns (client/game/js/panels/traffic-audio.js): `cuts` are its short presses, `hold` a blast's [start, steady from, steady to]
  { key: 'horn_car', user: 'keweldog', id: 182474, title: 'car horn.wav', kind: 'horn', cuts: [[1.23, 0.34], [1.63, 0.42]], hold: [1.63, 1.75, 2.4] },
  { key: 'horn_car_b', user: 'DeVern', id: 349922, title: 'Car Horn Honk.wav', kind: 'horn', cuts: [[0.01, 0.26], [1.47, 0.2], [1.73, 0.26]], hold: [2.53, 2.6, 2.9] },
  { key: 'horn_two_tone', user: 'boedie', id: 457425, title: 'boedie_alfa_romeo_MiTo_honking_car_horn.wav', kind: 'horn', cuts: [[1.15, 0.4], [4.53, 0.34]], hold: [1.15, 1.2, 1.41] },
  { key: 'horn_vintage', user: 'SpliceSound', id: 828939, title: '1933 Austin 10 Clifton Roadster horn', kind: 'horn', cuts: [[0.79, 0.45], [7.69, 0.5]], hold: [1.67, 1.85, 2.35] },
  { key: 'horn_truck', user: 'ikbenraar', id: 570603, title: 'Truck_horns.aif', kind: 'horn', cuts: [[1.11, 0.34], [8.61, 0.24]], hold: [1.45, 3.4, 4.6] },
  { key: 'horn_small', user: 'tm1000', id: 94868, title: 'small horn.wav', kind: 'horn', cuts: [[0.21, 0.36], [1.11, 0.42], [2.41, 0.4]], hold: [1.11, 1.19, 1.44] },
  { key: 'horn_high', user: 'FartMuffin', id: 721413, title: 'Honk Honk High Pitched Car Horn', kind: 'horn', cuts: [[0.05, 0.24], [0.47, 0.22]], hold: [0.05, 0.1, 0.22] },
  { key: 'horn_beep', user: 'MicktheMicGuy', id: 434878, title: 'Car Honking', kind: 'horn', cuts: [[0, 0.17], [0.235, 0.17]] },
  // the hover bikes' engines (client/game/js/panels/bike-engine.js). `revs`: [from, to, [[seconds, firing Hz], ...]] read off
  // a spectrogram; `cyl` firings to a four-stroke cycle.
  { key: 'bike_four', user: 'Heigh-hoo', id: 49326, title: 'hayabusa1.aif', kind: 'engine', cyl: 4, cuts: [[5.05, 2.4]], revs: [
    [6, 10.6, [[6, 37]]], [12.5, 13.6, [[12.5, 44], [13.5, 95]]], [13.1, 14.2, [[12.5, 44], [13.5, 95], [14.2, 140]]],
    [13.9, 15.1, [[13.5, 95], [14.2, 140], [14.9, 185], [15.45, 217]]], [15.75, 17.05, [[15.65, 161], [17.1, 212]]] ] },
  { key: 'bike_vtwin', user: 'demodave', id: 502690, title: 'Harley Davidson Sportster - Idling with Engine Revs', kind: 'engine', cyl: 2, revs: [
    [10, 16.2, [[10, 17]]], [55.3, 56.5, [[55, 37], [55.7, 43], [56.4, 51], [57, 54.6]]], [57.4, 63, [[57, 54.6]]] ] },
  { key: 'bike_twin', user: 'AlexanderChe', id: 641223, title: 'bike, ignition, start, idle, working, rev, bmw f800gs', kind: 'engine', cyl: 2, cuts: [[25.1, 2.6]], revs: [
    [29, 36.5, [[29, 22]]], [203.2, 206, [[203, 46]]], [38.6, 42.6, [[38.5, 62], [42.6, 65]]], [189.8, 195.8, [[189.8, 78], [195.8, 80]]],
    [43.4, 44.4, [[43.4, 97], [43.9, 101], [44.4, 97]]] ] },
  { key: 'bike_pops', user: 'mudflea2', id: 705363, title: 'Large backfiring motorbike passes by.', kind: 'calls', cuts: [[3.28, 0.22], [10.58, 0.24], [10.86, 0.26]] },
  // BOOST: the nitrous going in, its hiss, the lines venting after, the flame lighting and the flame held
  { key: 'nitro_hit', user: 'strexet', id: 404333, title: 'Nitro Activation', kind: 'shot', max: 2.6 },
  { key: 'nitro_hiss', user: 'pawsound', id: 154841, title: 'compressed air.wav', kind: 'bed', len: 6, at: 14, rms: -20 },
  { key: 'nitro_vent', user: 'mcpable', id: 131934, title: 'Slips air release v1', kind: 'calls', cuts: [[0.31, 2.2]] },
  { key: 'burner_light', user: 'JSK_Productions', id: 829068, title: 'Afterburner (Close, Screamer, Quick Onset)', kind: 'calls', cuts: [[0.75, 4.4]] },
  { key: 'burner_roar', user: 'NickPeeters', id: 243763, title: 'gas vuur dakwerken gasbrander luchtballon.wav', kind: 'bed', len: 7, at: 0.8, rms: -18 },
  // Mount Cinder (client/game/js/panels/mountain-audio.js). The first three are a real volcano, Mount Yasur in Vanuatu, from its rim:
  // the lake boiling before a burst, the long roar of one, and bursts cut at their onsets.
  { key: 'volcano_lake', user: 'Hendrik', id: 176589, title: 'YasurVolcanoe-Vanuatu-TannaIsland-SmallEruption.wav', kind: 'bed', len: 22, at: 2, rms: -22, tame: true },
  { key: 'volcano_roar', user: 'Hendrik', id: 176589, title: 'YasurVolcanoe-Vanuatu-TannaIsland-SmallEruption.wav', kind: 'bed', len: 18, at: 46, rms: -18 },
  { key: 'volcano_blast', user: 'Hendrik', id: 176589, title: 'YasurVolcanoe-Vanuatu-TannaIsland-SmallEruption.wav', kind: 'calls', cuts: [[28.9, 9]] },
  { key: 'volcano_burst', user: 'pwigger0029', id: 710561, title: '661147__felixblume__volcano-mount-yasur-tanna-island-short', kind: 'calls', cuts: [[7.55, 3.6], [11.85, 8]] },
  { key: 'lava_flow', user: 'Fission9', id: 474852, title: 'Lava Loop 4', kind: 'bed', len: 24, rms: -23, tame: true },
  { key: 'rockfall', user: 'gfrog', id: 190505, title: 'Rocks falling over rocks, over a steep hill, like a cliff.flac', kind: 'calls', cuts: [[13.9, 2], [17.9, 2.4], [21.8, 2.8]] },
  { key: 'rockslide', user: 'betchkal', id: 500638, title: '20120808_064004 Cathedral Mountain rock slide, slow blocky chunks.wav', kind: 'calls', cuts: [[2.5, 9.5]] },
  // the wildlands (plugins/audio/soundscape.js): Yellowstone's mud pots, coyotes near and a pack far off, a raven
  { key: 'mud_pots', user: 'ProductionNow', id: 352904, title: 'Bubbling Mud with Steam', kind: 'bed', len: 11.5, at: 0.5, rms: -23, tame: true },
  { key: 'coyote', user: 'dkaufman', id: 256533, title: 'coyote barks and howls', kind: 'calls', cuts: [[0.15, 2.2], [12.7, 3], [16.6, 2.4], [31.1, 1.7], [35.1, 1.8], [41.5, 2.6]] },
  { key: 'coyote_pack', user: 'SamsterBirdies', id: 640060, title: 'coyotes howling', kind: 'calls', cuts: [[0.05, 9.7], [10.1, 9.5], [25, 9], [36, 8]] },
  { key: 'raven', user: 'TRP', id: 572720, title: 'Common Raven croaks overhead 77mel 9am B 181117.mp3', kind: 'calls', cuts: [[0.68, 0.5], [1.63, 0.5], [2.52, 0.85], [3.53, 0.55], [4.58, 0.5]] },
  // the Thornwarren: a big fire, a hung sign creaking, sheeting in the wind, scrap hung up to chime
  { key: 'bonfire', user: 'florianreichelt', id: 563764, title: 'bonfire flames sizzling', kind: 'bed', len: 24, rms: -24, tame: true },
  { key: 'sign_creak', user: 'Fenfright', id: 759692, title: 'weathervane:  A metal weathervane or pub sign creaking in the wind. Foley', kind: 'calls', cuts: [[0.84, 0.9], [2.38, 1.3], [3.97, 1], [6.9, 1.1], [10.1, 0.6]] },
  { key: 'sheet_flap', user: 'GeorgeHopkins', id: 448975, title: 'flag.wav', kind: 'calls', cuts: [[0.1, 2.6], [6.2, 3], [9.4, 3], [14.45, 2.2], [18, 3.4]] },
  { key: 'scrap_chime', user: 'SpliceSound', id: 218313, title: 'Dull metal windchimes.wav', kind: 'calls', cuts: [[2.35, 5], [7.4, 5], [18.4, 5], [26.7, 4.6]] },
];
export const pageOf = (s) => `https://freesound.org/people/${s.user}/sounds/${s.id}/`;
export const sampleId = (key) => `smp_field_${key}`;

// ── fetch ─────────────────────────────────────────────────────────────────────────────────────
async function fetchAll(only = null) {
  mkdirSync(CACHE, { recursive: true });
  for (const s of SOURCES) {
    if (only && !only.has(s.key)) continue;
    const out = join(CACHE, s.key + '.mp3');
    if (existsSync(out)) continue;
    const html = await (await fetch(pageOf(s), { headers: { 'User-Agent': 'Mozilla/5.0' } })).text();
    if (!/creativecommons\.org\/publicdomain\/zero\/1\.0/.test(html)) throw new Error(`${s.key}: ${pageOf(s)} is not CC0, refusing it`);
    const mp3 = /data-mp3="([^"]*)"/.exec(html)?.[1]?.replace('-lq.', '-hq.');
    if (!mp3) throw new Error(`${s.key}: no preview on ${pageOf(s)}`);
    writeFileSync(out, Buffer.from(await (await fetch(mp3)).arrayBuffer()));
    console.log('fetched', s.key);
    await new Promise((r) => setTimeout(r, 800));
  }
}

// ── signal ────────────────────────────────────────────────────────────────────────────────────
// ⚠ A FRESH DECODER EACH TIME: mpg123-decoder's reset() leaves it erroring on every frame after.
async function decode(bytes) {
  const { MPEGDecoder } = await import('mpg123-decoder');
  const dec = new MPEGDecoder();
  await dec.ready;
  const r = dec.decode(new Uint8Array(bytes));
  dec.free();
  const ch = r.channelData, n = r.samplesDecoded;
  const mono = new Float32Array(n);
  for (const c of ch) for (let i = 0; i < n; i++) mono[i] += c[i] / ch.length;
  return { x: mono, rate: r.sampleRate };
}

// windowed-sinc resample with the cutoff under the lower Nyquist
function resample(x, from, to) {
  if (from === to) return x;
  const ratio = from / to, n = Math.floor(x.length / ratio), out = new Float32Array(n);
  const fc = 0.45 * Math.min(1, to / from), half = 24;
  for (let i = 0; i < n; i++) {
    const c = i * ratio, k0 = Math.floor(c);
    let acc = 0, wsum = 0;
    for (let k = k0 - half + 1; k <= k0 + half; k++) {
      if (k < 0 || k >= x.length) continue;
      const t = k - c;
      const sinc = t === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * t) / (Math.PI * t);
      const w = 0.42 + 0.5 * Math.cos(Math.PI * t / half) + 0.08 * Math.cos(2 * Math.PI * t / half);
      acc += x[k] * sinc * w; wsum += sinc * w;
    }
    out[i] = wsum ? acc / wsum : 0;
  }
  return out;
}

// DC out and a gentle high-pass at ~40 Hz, so handling rumble doesn't eat the level
function highpass(x, rate, f = 40) {
  const a = Math.exp(-2 * Math.PI * f / rate), y = new Float32Array(x.length);
  let px = 0, py = 0;
  for (let i = 0; i < x.length; i++) { py = a * (py + x[i] - px); px = x[i]; y[i] = py; }
  return y;
}

// short-term level in dB, one value per `hop` seconds
function envelope(x, rate, hop = 0.01) {
  const h = Math.max(1, Math.round(hop * rate)), out = new Float32Array(Math.floor(x.length / h));
  for (let j = 0; j < out.length; j++) {
    let s = 0;
    for (let i = j * h; i < (j + 1) * h; i++) s += x[i] * x[i];
    out[j] = 10 * Math.log10(s / h + 1e-12);
  }
  return out;
}

const rmsDb = (x) => { let s = 0; for (const v of x) s += v * v; return 10 * Math.log10(s / x.length + 1e-12); };
const peakOf = (x) => { let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); return p; };
const scale = (x, g) => { for (let i = 0; i < x.length; i++) x[i] *= g; return x; };

// the window of `len` seconds whose 0.5 s level swings least (or, unsteady, just the loudest middle)
function pickWindow(x, rate, len, steady) {
  const L = Math.min(x.length, Math.round(len * rate));
  const env = envelope(x, rate, 0.5), per = Math.round(len / 0.5);
  if (env.length <= per) return [0, L];
  let best = 0, bestScore = Infinity;
  // stay off the first and last half second: fades and handling
  for (let j = 1; j + per < env.length - 1; j++) {
    const w = env.subarray(j, j + per);
    const mean = w.reduce((a, b) => a + b, 0) / w.length;
    const sd = Math.sqrt(w.reduce((a, b) => a + (b - mean) ** 2, 0) / w.length);
    const score = steady === false ? -mean : sd - mean * 0.05;
    if (score < bestScore) { bestScore = score; best = j; }
  }
  const s = Math.round(best * 0.5 * rate);
  return [s, Math.min(L, x.length - s)];
}

// a loop body of `len` samples taken from x[s ...], its end crossfaded (equal power) into its start
function loopBody(x, s, len, xf) {
  const B = new Float32Array(len);
  for (let i = 0; i < len; i++) B[i] = x[s + xf + i] ?? 0;
  // B continues into x[s+xf+len ...]; fade that continuation over B's head so the end runs into it
  for (let i = 0; i < xf; i++) {
    const t = i / xf, a = Math.sin(t * Math.PI / 2), b = Math.cos(t * Math.PI / 2);
    B[i] = (x[s + xf + i] ?? 0) * a + (x[s + xf + len + i] ?? 0) * b;
  }
  return B;
}

// A CLICK IN A BED IS A BANG EVERY TIME ROUND. A knocked microphone or one drop on it can stand 36 dB over the wind it's
// in: heard once a loop, and hard enough to push the master limiter down on everything else playing (wind_breeze did both
// till 2026-12-27). So whatever stands more than TAME dB over a loop's own level is turned down to it, over a few
// milliseconds either side, round the loop's join as well. Asked for by a source (`tame: true`), since a slap of water on a
// quay stands as far over its bed and is what the recording's for.
const TAME = 16;
function tame(B, rate) {
  let e = 0;
  for (const v of B) e += v * v;
  const n = B.length, top = Math.sqrt(e / n) * Math.pow(10, TAME / 20), w = Math.round(0.004 * rate);
  if (peakOf(B) <= top) return B;
  const need = new Float32Array(n).fill(1);
  for (let i = 0; i < n; i++) if (Math.abs(B[i]) > top) { const g = top / Math.abs(B[i]); for (let k = -w; k <= w; k++) { const j = (i + k + n) % n; if (g < need[j]) need[j] = g; } }
  // the running mean of the least gain asked for near by: never over what's needed, and no corner in it
  let sum = 0;
  for (let k = -w; k <= w; k++) sum += need[(k + n) % n];
  const g = new Float32Array(n);
  for (let i = 0; i < n; i++) { g[i] = sum / (2 * w + 1); sum += need[(i + w + 1) % n] - need[(i - w + n) % n]; }
  for (let i = 0; i < n; i++) B[i] *= g[i];
  return B;
}

// the calls: runs of level within `floor` dB of the loudest, merged across short gaps
function findCalls(x, rate, { n = 6, max = 2.5, gap = 0.12, floor = 22, min = 0.06 } = {}) {
  const hop = 0.01, env = envelope(x, rate, hop);
  const top = Math.max(...env), on = env.map((v) => v > top - floor);
  const runs = [];
  for (let j = 0; j < on.length; j++) {
    if (!on[j]) continue;
    let k = j; while (k < on.length && on[k]) k++;
    const last = runs[runs.length - 1];
    if (last && (j - last[1]) * hop < gap) last[1] = k; else runs.push([j, k]);
    j = k;
  }
  const calls = runs.map(([a, b]) => {
    let pk = -Infinity; for (let j = a; j < b; j++) pk = Math.max(pk, env[j]);
    return { s: a * hop, d: (b - a) * hop, pk };
  }).filter((c) => c.d >= min && c.d <= max);
  calls.sort((p, q) => q.pk - p.pk);
  return calls.slice(0, n).sort((p, q) => p.s - q.s);
}

function fadeEdges(x, rate, inS = 0.01, outS = 0.04) {
  const a = Math.round(inS * rate), b = Math.round(outS * rate);
  for (let i = 0; i < a && i < x.length; i++) x[i] *= i / a;
  for (let i = 0; i < b && i < x.length; i++) x[x.length - 1 - i] *= i / b;
  return x;
}

// A held note's sustain loop: out of the steady stretch [from, to] seconds of `x`, the pair of points where the wave
// best matches itself, as far apart as they'll go, with the end crossfaded into what leads up to the start. Hands
// back the blast from `s0` to the loop's end, the loop once more after it (a decoder's delay can't open the seam), and
// where the loop is in it, in samples.
function sustain(x, rate, s0, from, to) {
  const w = Math.round(0.02 * rate), xf = Math.min(Math.round(0.06 * rate), Math.round((to - from) * rate * 0.3)), a0 = Math.round(from * rate) + xf, z = Math.round(to * rate), step = 3;
  let best = -9, A = a0, Bz = z;
  for (let a = a0; a < a0 + Math.round(0.012 * rate); a += step) for (let b = Math.round(a + (z - a) * 0.6); b < z; b += 1) {
    let xy = 0, xx = 0, yy = 0;
    for (let k = -w; k < w; k += step) { const p = x[a + k], q = x[b + k]; xy += p * q; xx += p * p; yy += q * q; }
    const c = xy / Math.sqrt(xx * yy + 1e-12) + 0.06 * ((b - a) / (z - a0));   // (longer is better, if it matches as well)
    if (c > best) { best = c; A = a; Bz = b; }
  }
  const i0 = Math.max(0, Math.round(s0 * rate)), pad = Math.round(0.25 * rate), out = new Float32Array(Bz - i0 + pad);
  out.set(x.subarray(i0, Bz));
  // (the two halves match, so the fade is linear: an equal-power one would bulge)
  for (let k = 0; k < xf; k++) { const t = (k + 1) / xf; out[Bz - i0 - xf + k] = x[Bz - xf + k] * (1 - t) + x[A - xf + k] * t; }
  const L = Bz - A;
  for (let k = 0; k < pad; k++) out[Bz - i0 + k] = out[A - i0 + (k % L)];
  for (let k = 0; k < 40; k++) out[k] *= k / 40;
  return { seg: out, a: A - i0, b: Bz - i0 };
}

// trim a one-shot to where its level is within 40 dB of its peak, `max` seconds at most
function trimShot(x, rate, max) {
  const env = envelope(x, rate, 0.01), top = Math.max(...env);
  let a = env.findIndex((v) => v > top - 30), b = env.length - 1;
  while (b > a && env[b] < top - 40) b--;
  const s = Math.max(0, Math.round((a * 0.01 - 0.02) * rate)), e = Math.min(x.length, Math.round(((b + 1) * 0.01) * rate), s + Math.round(max * rate));
  return fadeEdges(x.slice(s, e), rate, 0.005, Math.min(0.6, (e - s) / rate * 0.3));
}

async function encode(x) {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const enc = new Mp3Encoder(1, RATE, KBPS);
  const pcm = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767)));
  const parts = [];
  for (let i = 0; i < pcm.length; i += 1152) { const b = enc.encodeBuffer(pcm.subarray(i, i + 1152)); if (b.length) parts.push(Buffer.from(b)); }
  const end = enc.flush(); if (end.length) parts.push(Buffer.from(end));
  return Buffer.concat(parts);
}

// how far the decoded MP3 runs behind the PCM that went in, in seconds (the encoder's delay)
function delayOf(src, dec, rate) {
  const span = Math.min(src.length, Math.round(rate * 2)), maxLag = Math.round(rate * 0.1);
  let best = 0, bestC = -Infinity;
  for (let lag = 0; lag < maxLag; lag++) {
    let c = 0;
    for (let i = 0; i < span; i += 2) c += src[i] * (dec[i + lag] ?? 0);
    if (c > bestC) { bestC = c; best = lag; }
  }
  return best / rate;
}

const r3 = (v) => Math.round(v * 1000) / 1000;
const r1 = (v) => Math.round(v * 10) / 10;

// integrated loudness (BS.1770: absolute gate -70, relative gate -10), as loudness-smoke measures a loop
function integrated(x, fs) {
  const z = blocks(kWeight(x, fs), fs).filter((m) => lufs(m) > -70);
  if (!z.length) return -Infinity;
  const rel = lufs(z.reduce((a, b) => a + b, 0) / z.length) - 10;
  const g = z.filter((m) => lufs(m) > rel);
  return lufs(g.reduce((a, b) => a + b, 0) / g.length);
}

async function buildOne(s) {
  const src = join(CACHE, s.key + '.mp3');
  if (!existsSync(src)) throw new Error(`${s.key}: no ${src}; run with --fetch first`);
  const d = await decode(readFileSync(src));
  // only the stretch a source asks for is resampled: some originals run minutes (`t0` puts its times back)
  const spans = s.kind === 'engine' ? [...s.revs, ...(s.cuts || []).map(([t, n]) => [t, t + n])] : s.kind === 'bed' && s.at != null ? [[s.at, s.at + s.len + 1.6]] : null;
  const c0 = spans ? Math.floor(Math.max(0, Math.min(...spans.map((r) => r[0])) - 1) * d.rate) : 0, t0 = c0 / d.rate;
  const cut = spans ? d.x.subarray(c0, Math.ceil((Math.max(...spans.map((r) => r[1])) + 1) * d.rate)) : d.x;
  let x = highpass(resample(cut, d.rate, RATE), RATE);
  let out, meta = {};
  if (s.kind === 'bed') {
    const xf = Math.round(1.5 * RATE), pad = Math.round(0.25 * RATE);
    const want = Math.round(s.len * RATE);
    // a bed cut by hand: only the stretch from `at`, the loop and its crossfade
    if (s.at != null) x = x.slice(Math.round((s.at - t0) * RATE), Math.round((s.at - t0 + s.len + 1.5 + 0.1) * RATE));
    const [w0, wl] = pickWindow(x, RATE, s.len + 1.5 + 0.1, s.steady);
    const len = Math.min(want, wl - xf - 4);
    const B = loopBody(x, w0, len, xf);
    if (s.tame) tame(B, RATE);
    scale(B, Math.pow(10, ((s.rms ?? -22) - rmsDb(B)) / 20));
    const pk = peakOf(B); if (pk > 0.89) scale(B, 0.89 / pk);
    out = new Float32Array(pad + len + pad);
    for (let i = 0; i < pad; i++) out[i] = B[len - pad + i];
    out.set(B, pad);
    for (let i = 0; i < pad; i++) out[pad + len + i] = B[i];
    meta = { loop: [pad / RATE, (pad + len) / RATE] };
  } else if (s.kind === 'calls') {
    // a busy recording runs its calls together at a low floor: raise it until they come apart
    let calls = [];
    // (and if raising it loses them all, as a short recording of two squeaks does, keep the most it found)
    let most = [];
    if (s.cuts) calls = s.cuts.map(([t, d]) => ({ s: t, d }));
    else for (const floor of [22, 16, 12, 8, 5]) { calls = findCalls(x, RATE, { ...s, floor }); if (calls.length > most.length) most = calls; if (calls.length >= Math.min(s.n ?? 6, 3)) break; }
    if (!calls.length) calls = most;
    if (!calls.length) throw new Error(`${s.key}: found no calls`);
    const gap = Math.round(0.25 * RATE), lead = s.cuts ? 0 : 0.03, tail = s.cuts ? 0 : 0.08, parts = [], slices = [];
    let at = gap;
    for (const c of calls) {
      const a = Math.max(0, Math.round((c.s - lead) * RATE)), b = Math.min(x.length, Math.round((c.s + c.d + tail) * RATE));
      // a hand cut ends mid-sound, so it fades over its last quarter (at most 0.8 s)
      const seg = s.cuts ? fadeEdges(x.slice(a, b), RATE, 0.02, Math.min(0.8, c.d * 0.25)) : fadeEdges(x.slice(a, b), RATE, 0.008, 0.06);
      parts.push(seg); slices.push([at / RATE, seg.length / RATE]);
      at += seg.length + gap;
    }
    out = new Float32Array(at);
    let p = gap; for (const seg of parts) { out.set(seg, p); p += seg.length + gap; }
    scale(out, 0.89 / (peakOf(out) || 1));
    meta = { slices };
  } else if (s.kind === 'engine') {
    const gap = Math.round(0.25 * RATE), parts = [], slices = [], revs = [];
    let at = gap;
    for (const [t, d] of s.cuts || []) { const seg = fadeEdges(x.slice(Math.round((t - t0) * RATE), Math.round((t - t0 + d) * RATE)), RATE, 0.01, 0.5); scale(seg, 0.89 / (peakOf(seg) || 1)); parts.push(seg); slices.push([at / RATE, seg.length / RATE]); at += seg.length + gap; }
    for (const { loop, hz, match } of engineLoops(x, RATE, s, t0)) {
      // the loop with a little of itself either side, as a bed's: a decoder's delay moves both points together
      const pad = Math.round(0.12 * RATE), L = loop.length, seg = new Float32Array(L + 2 * pad).map((_, i) => loop[(((i - pad) % L) + L) % L]);
      scale(seg, Math.pow(10, (-15 - rmsDb(seg)) / 20)); const pk = peakOf(seg); if (pk > 0.92) scale(seg, 0.92 / pk);
      parts.push(seg); revs.push([(at + pad) / RATE, (at + pad + L) / RATE, hz]); at += seg.length + gap;
      console.log(`  ${s.key}: ${hz.toFixed(1)} Hz firing, ${(L / RATE).toFixed(2)} s, ends match ${match.toFixed(2)}`);
    }
    out = new Float32Array(at);
    let p = gap; for (const seg of parts) { out.set(seg, p); p += seg.length + gap; }
    meta = { ...(slices.length ? { slices } : {}), revs };
  } else if (s.kind === 'horn') {
    const gap = Math.round(0.25 * RATE), parts = [], slices = [];
    let at = gap;
    for (const [t, d] of s.cuts) { const seg = fadeEdges(x.slice(Math.max(0, Math.round(t * RATE)), Math.round((t + d) * RATE)), RATE, 0.003, 0.05); parts.push(seg); slices.push([at / RATE, seg.length / RATE]); at += seg.length + gap; }
    meta = { slices };
    if (s.hold) { const h = sustain(x, RATE, ...s.hold); parts.push(h.seg); meta.hold = [at / RATE, (at + h.a) / RATE, (at + h.b) / RATE]; at += h.seg.length + gap; }
    out = new Float32Array(at);
    let p = gap; for (const seg of parts) { out.set(seg, p); p += seg.length + gap; }
    scale(out, 0.89 / (peakOf(out) || 1));
  } else {
    out = trimShot(x, RATE, s.max ?? 6);
    scale(out, 0.89 / (peakOf(out) || 1));
    meta = { slices: [[0, out.length / RATE]] };
  }
  const mp3 = await encode(out);
  // put the loop points and slices in the decoded file's time
  const back = (await decode(mp3)).x;
  const dly = delayOf(out, back, RATE);
  // and how loud each is, in LUFS as loudness-smoke measures it (a loop integrated, a call its
  // momentary max), so a cue can set a recording's gain from its own target: fieldGain() below
  if (meta.loop) {
    meta.loop = meta.loop.map((t) => r3(t + dly));
    meta.lufs = r1(integrated(back.subarray(Math.round(meta.loop[0] * RATE), Math.round(meta.loop[1] * RATE)), RATE));
  }
  if (meta.slices) meta.slices = meta.slices.map(([a, b]) => {
    const s0 = r3(a + dly);
    return [s0, r3(b), r1(momentaryMax(back.subarray(Math.round(s0 * RATE), Math.round((s0 + b) * RATE)), RATE))];
  });
  // ⚠ To the sample, not the millisecond: the two ends are matched on the wave, and a horn's goes round in half of one.
  if (meta.hold) { meta.hold = meta.hold.map((t) => +(t + dly).toFixed(6)); 
    // (its loudness as it's held, a second and a half of it: a loop can be shorter than the meter's window)
    const a = Math.round(meta.hold[1] * RATE), n = Math.round(meta.hold[2] * RATE) - a, held = new Float32Array(Math.round(1.5 * RATE)).map((_, i) => back[a + (i % n)]);
    meta.hold.push(r1(integrated(held, RATE))); }
  // (as the horns: to the sample)
  if (meta.revs) meta.revs = meta.revs.map(([a, b, hz]) => {
    a += dly; b += dly;
    const i = Math.round(a * RATE), n = Math.round(b * RATE) - i, held = new Float32Array(Math.round(3 * RATE)).map((_, k) => back[i + (k % n)]);
    return [+a.toFixed(6), +b.toFixed(6), r1(hz), r1(integrated(held, RATE))];
  });
  // a slice 10 LU under the loudest is a distant bird or the room, and levelled up it's mostly hiss
  if (meta.slices?.length > 1) { const top = Math.max(...meta.slices.map((s) => s[2])); meta.slices = meta.slices.filter((s) => s[2] >= top - 10); }
  return { mp3, meta, dur: r3(back.length / RATE), dly };
}

// `only`: the keys to build; every other recording keeps its row and its line in the table as they are
async function build(only = null) {
  const table = {};
  let total = 0;
  const kept = only ? (await import(pathToFileURL(join(ROOT, 'client/shared/field-recordings.js')).href + '?' + Date.now())).FIELD : {};
  for (const s of SOURCES) {
    if (only && !only.has(s.key)) { if (kept[s.key]) table[s.key] = kept[s.key]; continue; }
    const { mp3, meta, dur, dly } = await buildOne(s);
    const id = sampleId(s.key);
    const row = {
      base_note: 60,
      category: 'ambient',
      config: { field: { key: s.key, kind: s.kind, ...meta }, gain: 1, source: { licence: 'CC0 1.0', page: pageOf(s), title: s.title, user: s.user } },
      data: mp3.toString('base64'),
      echo_mix: 0,
      enabled: 1,
      id,
      loop_end: 0,
      loop_start: 0,
      mime_type: 'audio/mpeg',
      name: 'field_' + s.key,
      priority: 3,
      snes_bits: 0,
      snes_rate: RATE,
    };
    writeFileSync(join(ROOT, 'content/audio_samples', id + '.json'), JSON.stringify(row, null, 2) + '\n');
    table[s.key] = { id, kind: s.kind, dur, ...meta };
    total += mp3.length;
    console.log(`${s.key.padEnd(14)} ${s.kind.padEnd(5)} ${String(mp3.length >> 10).padStart(4)} KB  ${dur.toFixed(1).padStart(5)} s  delay ${(dly * 1000).toFixed(0)} ms  ${[meta.slices && meta.slices.length + ' slices', meta.revs && meta.revs.length + ' revs', meta.loop && 'loop ' + meta.loop.join('..')].filter(Boolean).join(', ')}`);
  }
  const js = `// GENERATED by scripts/audio/build-field-recordings.mjs. Don't edit; change the script and re-run it.
//
// The field recordings SIREN plays as \`sample\` layers: CC0 recordings from Freesound, credited in
// docs/reference/bibliography.md. \`loop\` is a bed's loop [start, end] and \`slices\` a recording's
// separate calls as [start, length], both in seconds of the decoded file. \`hold\` is a blast that can be held: where it
// starts, its loop's two ends, and how loud the loop is. \`revs\` is an engine's loops, lowest first: [start, end, firing Hz, LUFS].

export const FIELD = ${JSON.stringify(table, null, 1).replace(/\n\s+(?=[\d\]])/g, ' ')};

const dbGain = (lu, target) => (Number.isFinite(lu) ? Math.min(4, Math.pow(10, (target - lu) / 20)) : 1);

// A bed as a sample layer, levelled to \`target\` LUFS (integrated), or null for an unknown key.
export function fieldBed(key, target = -20, extra = {}) {
  const f = FIELD[key];
  if (!f?.loop) return null;
  return { sample: f.id, loop: f.loop, gain: +dbGain(f.lufs, target).toFixed(3), adsr: { a: 2, d: 0, s: 1, r: 2 }, ...extra };
}

// One call from a recording as a sample layer, picked by \`seed\` (any integer, so a seeded caller
// gets the same one) and levelled to \`target\` LUFS (momentary max). \`length\` is its length in seconds.
export function fieldCall(key, seed = 0, target = -16, extra = {}) {
  const f = FIELD[key];
  if (!f?.slices?.length) return null;
  const s = f.slices[((Math.floor(seed) % f.slices.length) + f.slices.length) % f.slices.length];
  return { sample: f.id, offset: s[0], length: s[1], gain: +dbGain(s[2], target).toFixed(3), adsr: { a: 0.004, d: 0, s: 1, r: 0.05 }, ...extra };
}

// A held note off a recording that was cut with a hold (a car horn leant on): the attack as recorded, then its steady part looped
// for as long as the cue holds. Null for a recording without one.
export function fieldHold(key, target = -16, extra = {}) {
  const h = FIELD[key]?.hold;
  return h ? { sample: FIELD[key].id, offset: h[0], loop: [h[1], h[2]], gain: +dbGain(h[3], target).toFixed(3), adsr: { a: 0.004, d: 0, s: 1, r: 0.07 }, ...extra } : null;
}

// Every sample id, for AudioEngine.preloadSamples.
export const fieldIds = (keys) => (keys || Object.keys(FIELD)).map((k) => FIELD[k]?.id).filter(Boolean);
`;
  writeFileSync(join(ROOT, 'client/shared/field-recordings.js'), js);
  console.log(`${SOURCES.length} recordings, ${(total / 1024).toFixed(0)} KB of MP3`);
}

// run, not imported (field-smoke and the docs read SOURCES)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // --only a,b: fetch or build just those recordings
  const oi = process.argv.indexOf('--only'), only = oi > 0 ? new Set(process.argv[oi + 1].split(',')) : null;
  if (process.argv.includes('--fetch')) await fetchAll(only);
  else await build(only);
  process.exit(0);   // the WASM decoder holds the event loop open
}
