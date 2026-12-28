const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sdk = JSON.parse(fs.readFileSync(path.join(root, 'artifacts/workout-catalog/sdk-sports.json'), 'utf8').replace(/^\uFEFF/, ''));
// Exclude board games, driving and ambiguous vendor labels from the fitness picker.
const excluded = new Set([133,139,159,160,165,166,167,168,169,173,181,182,183,184,185]);
const group = {
  Cardio: [1,3,4,6,7,8,9,10,15,23,32,38,43,44,45,63,66,67,76,77,79,85,172,177,178,179,180],
  Strength: [13,24,25,28,29,39,40,41,42,46,47,78,80,81,82,84,86,88,90,174,175,176],
  'Mind & body': [16,87,89,91,109],
  'Racket sports': [17,21,22,121],
  'Team sports': [18,19,20,35,48,49,50,51,52,118,119,120,123,124,125,126,127,129,130,131,132,134,154,157],
  Dance: [31,...Array.from({length:15},(_,i)=>92+i)],
  Combat: [27,83,107,108,110,111,112,113,114,115,116,117],
  Outdoor: [2,5,11,33,53,62,64,65,68,69,70,71,72,73,74,75,156,170,171],
  Winter: [14,58,59,60,61,...Array.from({length:11},(_,i)=>142+i)],
  Water: [12,26,30,56,57,128,135,136,137,138,140,141],
};
const foot = new Set([1,2,3,4,5,11,45,62,63,64,65,68,177,178,179]);
const cycle = new Set([7,8,66,67,77,180]);
const outside = new Set([1,2,5,7,11,45,62,64,65,66,68,177,178,179,180]);
const titles = {1:'Outdoor run',2:'Outdoor walk',3:'Indoor run',4:'Indoor walk',5:'Hiking',6:'Stepper',7:'Cycling',8:'Indoor cycling',9:'Elliptical',10:'Rowing machine',11:'Mountaineering',12:'Swimming',13:'Sit-ups',14:'Skiing',15:'Jump rope',16:'Yoga',17:'Table tennis',20:'Football',23:'Stair climbing',24:'Fitness',25:'Weightlifting',26:'Diving',28:'Exercise ball',29:'Squat training',33:'Rock climbing',34:'General sport',35:'Ball sports',36:'Fitness game',37:'Leisure activity',41:'Horizontal bar',42:'Parallel bars',44:'Track and field',46:'Push-ups',47:'Dumbbell training',48:'Rugby',50:'Baseball & softball',56:'Rowing',57:'Sailing',58:'Skating',60:'Ice hockey',61:'Sledding',62:'Brisk walking',63:'Treadmill running',65:'Race walking',67:'BMX',70:'Hunting',74:'ATV riding',76:'Climbing machine',77:'Spinning',78:'Indoor fitness',79:'Mixed aerobics',81:'Bodybuilding',82:'Group gymnastics',85:'Step training',87:'Flexibility',88:'Free training',90:'Battle ropes',91:'Stretching',96:'Hip-hop',99:'Jazz dance',100:'Hip-hop dance',103:'Folk dance',107:'Wrestling',108:'Martial arts',114:'Sparring',116:'Jiu-jitsu',122:'Croquet',126:'Sepak takraw',129:'Shuttlecock',131:'Sandbag ball',135:'Outdoor boating',137:'Dragon boating',138:'Paddleboarding',140:'Rafting',142:'Snowboarding',143:'Snowboard training',146:'Ski orienteering',147:'Biathlon',150:'Snow karting',153:'Hula hoop',155:'Darts',156:'Kite flying',158:'Shuttlecock kicking',163:'Table football',164:'Motion gaming',171:'Horse riding',172:'Stair training',174:'Seated press',175:'Seated chest press',176:'Barbell training',177:'Distance running',178:'Sprint training',179:'Interval running',180:'Road cycling',188:'Spinning top'};
const label = key => key.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/_/g,' ').toLowerCase().replace(/^./,c=>c.toUpperCase());
const entries = sdk.filter(s=>!excluded.has(s.id)).map(s=>{
  const category = Object.keys(group).find(k=>group[k].includes(s.id)) ?? 'Other';
  const profile = foot.has(s.id) ? 'foot' : cycle.has(s.id) ? 'cycle' : category === 'Mind & body' ? 'mind' : 'heart';
  return {...s,title:titles[s.id] ?? label(s.key),category,profile,outdoor:outside.has(s.id),water:category==='Water'};
});
fs.writeFileSync(path.join(root,'workoutCatalog.ts'), `// Generated from the supplied SDK ESportType catalogue. IDs and key casing are protocol values.\nexport const workoutCatalog = ${JSON.stringify(entries,null,2)} as const;\nexport const workoutCategories = ${JSON.stringify([...Object.keys(group),'Other'])} as const;\nexport type SportKey = typeof workoutCatalog[number]['key'];\nexport type WorkoutCategory = typeof workoutCategories[number];\nexport type WorkoutProfile = 'foot' | 'cycle' | 'mind' | 'heart';\n`);
console.log(`Generated ${entries.length} workout entries from ${sdk.length} SDK sport types.`);
