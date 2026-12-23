import { getLang } from '../i18n';
import type { CustomExercise } from '../types';

// The exercise library: what people actually do in a gym, at home and on the
// road, each with the muscles it works, what it needs and one line on doing it
// well. Written for Orpit in both languages, and loaded only with the Workouts
// pages.
//
// A set keeps the exercise's id, so its history follows it whatever language
// the app is in. `aka` holds the other names people type or import.

export type Muscle =
  | 'chest' | 'shoulders' | 'triceps' | 'biceps' | 'forearms'
  | 'lats' | 'upperback' | 'traps' | 'lowerback' | 'abs'
  | 'glutes' | 'quads' | 'hamstrings' | 'calves' | 'adductors'
  | 'cardio';

export type Equipment = 'barbell' | 'dumbbell' | 'machine' | 'cable' | 'bodyweight' | 'kettlebell' | 'band' | 'other';

/**
 * What a set of it is: weight and reps, reps with the body's own weight
 * (plus any added), a time held, or a distance and a time.
 */
export type ExKind = 'weight' | 'body' | 'time' | 'cardio';

export interface Exercise {
  id: string;
  name: string;
  ar: string;
  muscle: Muscle;
  also: Muscle[];
  equip: Equipment;
  kind: ExKind;
  tip: string;
  tipAr: string;
  aka: string[];
  /** The person's own. */
  custom?: boolean;
}

type Row = [id: string, name: string, ar: string, muscle: Muscle, also: string, equip: Equipment, kind: ExKind, tip: string, tipAr: string, aka?: string];

const ROWS: Row[] = [
  // ---- Chest ----
  ['bench', 'Bench press (barbell)', 'ضغط الصدر بالبار', 'chest', 'triceps,shoulders', 'barbell', 'weight', 'Shoulder blades pinned back, bar to mid-chest, elbows a little tucked.', 'ثبّت لوحي الكتف للخلف، وأنزل البار إلى منتصف الصدر، والمرفقان مائلان للداخل قليلًا.', 'bench press|bench|flat bench press|barbell bench press|flat barbell bench press|بنش|بنش بريس'],
  ['bench-db', 'Bench press (dumbbell)', 'ضغط الصدر بالدمبل', 'chest', 'triceps,shoulders', 'dumbbell', 'weight', 'Lower until your elbows are level with the bench, then press up and slightly in.', 'أنزل حتى يصل المرفقان إلى مستوى المقعد، ثم ادفع لأعلى وللداخل قليلًا.', 'dumbbell bench press|db bench press|dumbbell press|flat dumbbell press'],
  ['bench-smith', 'Bench press (Smith machine)', 'ضغط الصدر بجهاز سميث', 'chest', 'triceps,shoulders', 'machine', 'weight', 'Set the bench so the bar meets mid-chest, and keep your feet flat.', 'اضبط المقعد ليلامس البار منتصف الصدر، وأبقِ قدميك ثابتتين على الأرض.', 'smith machine bench press'],
  ['bench-incline', 'Incline bench press (barbell)', 'ضغط الصدر المائل بالبار', 'chest', 'shoulders,triceps', 'barbell', 'weight', 'Bench at about 30°, bar to the upper chest.', 'المقعد بزاوية 30° تقريبًا، وأنزل البار إلى أعلى الصدر.', 'incline bench press|bench press incline|incline barbell bench press|incline press'],
  ['bench-incline-db', 'Incline bench press (dumbbell)', 'ضغط الصدر المائل بالدمبل', 'chest', 'shoulders,triceps', 'dumbbell', 'weight', 'Bench at about 30°, a full stretch at the bottom without bouncing.', 'المقعد بزاوية 30° تقريبًا، ومدّ الصدر بالكامل في الأسفل دون ارتداد.', 'incline dumbbell press|incline dumbbell bench press|incline db press'],
  ['bench-incline-smith', 'Incline bench press (Smith machine)', 'ضغط الصدر المائل بجهاز سميث', 'chest', 'shoulders,triceps', 'machine', 'weight', 'The bar should come down to just below your collarbones.', 'ينزل البار إلى ما تحت عظمتي الترقوة مباشرة.', 'incline smith machine press'],
  ['bench-decline', 'Decline bench press (barbell)', 'ضغط الصدر المنحدر بالبار', 'chest', 'triceps', 'barbell', 'weight', 'Lock your legs in first, then bring the bar to the lower chest.', 'ثبّت ساقيك أولًا، ثم أنزل البار إلى أسفل الصدر.', 'decline bench press'],
  ['bench-close', 'Close-grip bench press', 'ضغط الصدر بقبضة ضيقة', 'triceps', 'chest,shoulders', 'barbell', 'weight', 'Hands shoulder-width, elbows close to your sides all the way.', 'اليدان بعرض الكتفين، والمرفقان قريبان من الجسم طوال الحركة.', 'bench press - close grip (barbell)|close grip bench press (barbell)|close grip bench press'],
  ['chest-press', 'Chest press (machine)', 'ضغط الصدر بالجهاز', 'chest', 'triceps,shoulders', 'machine', 'weight', 'Set the seat so the handles line up with mid-chest.', 'اضبط المقعد لتكون المقابض بمحاذاة منتصف الصدر.', 'chest press|machine chest press|seated chest press|iso-lateral chest press (machine)'],
  ['chest-press-incline', 'Incline chest press (machine)', 'ضغط الصدر المائل بالجهاز', 'chest', 'shoulders,triceps', 'machine', 'weight', 'Keep your back on the pad and stop just short of locking out.', 'أبقِ ظهرك على المسند، وتوقف قبل فرد المرفقين تمامًا.', 'incline chest press (machine)|incline machine press'],
  ['fly-db', 'Chest fly (dumbbell)', 'تفتيح الصدر بالدمبل', 'chest', 'shoulders', 'dumbbell', 'weight', 'A soft bend in the elbows that never changes; think of hugging a tree.', 'حافظ على انثناء خفيف ثابت في المرفقين، كأنك تعانق شجرة.', 'dumbbell fly|dumbbell flyes|chest fly'],
  ['fly-cable', 'Cable fly', 'تفتيح الصدر بالكابل', 'chest', 'shoulders', 'cable', 'weight', 'Step forward for tension at the start, and bring your hands together slowly.', 'تقدّم خطوة ليبقى الشد من البداية، وقرّب يديك ببطء.', 'cable crossover|cable fly crossovers|chest fly (cable)|low cable fly crossovers|cable flyes'],
  ['pec-deck', 'Chest fly (machine)', 'تفتيح الصدر بالجهاز', 'chest', 'shoulders', 'machine', 'weight', 'Elbows just below shoulder height, squeeze for a second.', 'المرفقان أسفل مستوى الكتف قليلًا، واعصر الصدر لثانية.', 'pec deck|butterfly (pec deck)|chest fly (machine)|butterfly|فراشة'],
  ['pushup', 'Push-up', 'تمرين الضغط', 'chest', 'triceps,shoulders,abs', 'bodyweight', 'body', 'One straight line from head to heels, chest to just above the floor.', 'جسمك خط مستقيم من الرأس إلى الكعبين، وانزل حتى يقترب الصدر من الأرض.', 'push up|pushups|push ups|press ups|ضغط'],
  ['pushup-incline', 'Incline push-up', 'ضغط مائل على مقعد', 'chest', 'triceps,shoulders', 'bodyweight', 'body', 'Hands on a bench or a wall: the higher they are, the easier it is.', 'ضع يديك على مقعد أو حائط: كلما ارتفعتا كان أسهل.', 'incline push up|incline push ups'],
  ['pushup-decline', 'Decline push-up', 'ضغط والقدمان مرفوعتان', 'chest', 'shoulders,triceps', 'bodyweight', 'body', 'Feet on a bench, hips level: don’t let your lower back sag.', 'القدمان على مقعد والحوض ثابت، ولا تدع أسفل ظهرك يهبط.', 'decline push up'],
  ['pushup-knee', 'Knee push-up', 'ضغط على الركبتين', 'chest', 'triceps,shoulders', 'bodyweight', 'body', 'A straight line from knees to head, the same depth as a full push-up.', 'خط مستقيم من الركبتين إلى الرأس، وبعمق الضغط الكامل نفسه.', 'knee push up|push up - knees'],
  ['pushup-diamond', 'Diamond push-up', 'ضغط الماسة', 'triceps', 'chest,shoulders', 'bodyweight', 'body', 'Hands together under your chest, elbows close to your body.', 'اليدان متلاصقتان تحت الصدر، والمرفقان قريبان من الجسم.', 'diamond push up|push up - close grip'],
  ['dip', 'Dip', 'المتوازي', 'chest', 'triceps,shoulders', 'bodyweight', 'body', 'Lean forward for chest, stay upright for triceps. Stop at 90°.', 'مِل للأمام لتشغيل الصدر، وابقَ مستقيمًا للترايسبس، وتوقف عند 90°.', 'chest dip|dips|triceps dip|parallel bar dips|chest dip (weighted)|triceps dip (weighted)|dips (bodyweight)'],
  ['dip-assisted', 'Dip (assisted)', 'المتوازي بمساعدة الجهاز', 'chest', 'triceps,shoulders', 'machine', 'weight', 'The weight here is the help you get: less is harder.', 'الوزن هنا هو المساعدة، فكلما قلّ كان أصعب.', 'triceps dip (assisted)|chest dip (assisted)|assisted dip'],
  ['pullover-db', 'Pullover (dumbbell)', 'بول أوفر بالدمبل', 'chest', 'lats', 'dumbbell', 'weight', 'Move only at the shoulders, and stop when you feel the stretch.', 'الحركة من الكتف فقط، وتوقف عندما تشعر بالشد.', 'dumbbell pullover|pullover'],
  ['floor-press', 'Floor press', 'ضغط الصدر على الأرض', 'chest', 'triceps', 'barbell', 'weight', 'Pause when your upper arms touch the floor, then press.', 'توقف لحظة عندما يلامس العضدان الأرض، ثم ادفع.', 'floor press (barbell)|floor press (dumbbell)'],

  // ---- Shoulders ----
  ['ohp', 'Overhead press (barbell)', 'ضغط الكتف بالبار واقفًا', 'shoulders', 'triceps,abs', 'barbell', 'weight', 'Squeeze your glutes, bar close to your face, head through at the top.', 'شد الأرداف، وأبقِ البار قريبًا من الوجه، وادفع رأسك للأمام في الأعلى.', 'overhead press|ohp|military press|shoulder press (barbell)|standing military press|strict press|strict military press (barbell)'],
  ['shoulder-press-db', 'Shoulder press (dumbbell)', 'ضغط الكتف بالدمبل', 'shoulders', 'triceps', 'dumbbell', 'weight', 'Start at ear level and press up without arching your back.', 'ابدأ عند مستوى الأذن، وادفع لأعلى دون تقويس الظهر.', 'overhead press (dumbbell)|dumbbell shoulder press|seated dumbbell press|seated shoulder press'],
  ['shoulder-press-machine', 'Shoulder press (machine)', 'ضغط الكتف بالجهاز', 'shoulders', 'triceps', 'machine', 'weight', 'Handles at about ear height, back flat on the pad.', 'المقابض عند مستوى الأذن تقريبًا، والظهر ملاصق للمسند.', 'seated shoulder press (machine)|machine shoulder press|shoulder press (machine plates)'],
  ['ohp-smith', 'Overhead press (Smith machine)', 'ضغط الكتف بجهاز سميث', 'shoulders', 'triceps', 'machine', 'weight', 'Bring the bar to your chin, elbows under your hands.', 'أنزل البار إلى الذقن، والمرفقان تحت اليدين.', 'smith machine shoulder press'],
  ['arnold', 'Arnold press', 'ضغط أرنولد', 'shoulders', 'triceps', 'dumbbell', 'weight', 'Palms face you at the bottom and away from you at the top.', 'راحتا اليدين نحوك في الأسفل، وإلى الأمام في الأعلى.', 'arnold press (dumbbell)'],
  ['push-press', 'Push press', 'ضغط الكتف بدفع الساقين', 'shoulders', 'triceps,quads', 'barbell', 'weight', 'A short dip of the knees, then drive the bar up in one go.', 'انثناءة قصيرة للركبتين، ثم ادفع البار لأعلى دفعة واحدة.', 'push press (barbell)'],
  ['landmine-press', 'Landmine press', 'ضغط الكتف باللاندماين', 'shoulders', 'chest,triceps', 'barbell', 'weight', 'Press up and forward, ribs down.', 'ادفع لأعلى وللأمام، مع إبقاء القفص الصدري منخفضًا.', ''],
  ['lateral-raise', 'Lateral raise (dumbbell)', 'رفرفة جانبية بالدمبل', 'shoulders', 'traps', 'dumbbell', 'weight', 'Lead with your elbows, stop at shoulder height, lower slowly.', 'ابدأ الحركة من المرفقين، وتوقف عند مستوى الكتف، وأنزل ببطء.', 'lateral raise|side raise|dumbbell lateral raise|side lateral raise|رفرفة'],
  ['lateral-raise-cable', 'Lateral raise (cable)', 'رفرفة جانبية بالكابل', 'shoulders', 'traps', 'cable', 'weight', 'Cable behind or in front, arm slightly ahead of your body.', 'الكابل خلفك أو أمامك، والذراع متقدمة قليلًا عن الجسم.', 'single arm lateral raise (cable)|cable lateral raise'],
  ['lateral-raise-machine', 'Lateral raise (machine)', 'رفرفة جانبية بالجهاز', 'shoulders', 'traps', 'machine', 'weight', 'Push through your elbows, not your hands.', 'ادفع بالمرفقين لا باليدين.', 'machine lateral raise'],
  ['front-raise', 'Front raise (dumbbell)', 'رفرفة أمامية بالدمبل', 'shoulders', 'chest', 'dumbbell', 'weight', 'Up to eye level without swinging your back.', 'ارفع حتى مستوى العين دون أرجحة الظهر.', 'front raise|dumbbell front raise|front raise (barbell)|front raise (cable)'],
  ['rear-delt-fly', 'Rear delt fly (dumbbell)', 'رفرفة خلفية بالدمبل', 'shoulders', 'upperback', 'dumbbell', 'weight', 'Chest almost level with the floor, open wide with soft elbows.', 'الصدر شبه موازٍ للأرض، وافتح ذراعيك مع انثناء خفيف في المرفقين.', 'rear delt reverse fly (dumbbell)|reverse fly (dumbbell)|bent over lateral raise|reverse fly|rear delt fly'],
  ['rear-delt-machine', 'Rear delt fly (machine)', 'رفرفة خلفية بالجهاز', 'shoulders', 'upperback', 'machine', 'weight', 'Chest on the pad, arms at shoulder height, don’t shrug.', 'الصدر على المسند، والذراعان بمستوى الكتف، ولا ترفع كتفيك.', 'rear delt reverse fly (machine)|reverse fly (machine)|reverse pec deck'],
  ['rear-delt-cable', 'Rear delt fly (cable)', 'رفرفة خلفية بالكابل', 'shoulders', 'upperback', 'cable', 'weight', 'Cross the cables and pull out and back with straight-ish arms.', 'اعكس الكابلين واسحب للخارج وللخلف بذراعين شبه مفرودتين.', 'rear delt reverse fly (cable)'],
  ['face-pull', 'Face pull', 'سحب الكابل إلى الوجه', 'shoulders', 'upperback,traps', 'cable', 'weight', 'Pull the rope to your forehead and turn your thumbs back.', 'اسحب الحبل نحو الجبهة، وأدر الإبهامين للخلف.', 'face pull (cable)'],
  ['upright-row', 'Upright row', 'سحب البار للذقن', 'shoulders', 'traps,biceps', 'barbell', 'weight', 'A wide grip, and only as high as your shoulders are happy.', 'قبضة واسعة، ولا ترفع أعلى مما يرتاح له كتفك.', 'upright row (barbell)|upright row (dumbbell)|upright row (cable)'],
  ['pike-pushup', 'Pike push-up', 'ضغط الكتف بوزن الجسم', 'shoulders', 'triceps', 'bodyweight', 'body', 'Hips high, head travels down between your hands.', 'الحوض مرفوع، وينزل الرأس بين اليدين.', 'pike push up|pike pushup'],
  ['handstand-pushup', 'Handstand push-up', 'ضغط الوقوف على اليدين', 'shoulders', 'triceps', 'bodyweight', 'body', 'Heels on a wall and a slow way down.', 'الكعبان على الحائط، وانزل ببطء.', 'handstand push up'],
  ['external-rotation', 'External rotation (cable)', 'دوران الكتف للخارج بالكابل', 'shoulders', '', 'cable', 'weight', 'Elbow pinned to your side; light weight, slow turns.', 'المرفق ثابت بجانب الجسم، بوزن خفيف ودوران بطيء.', 'cable external rotation|external rotation'],

  // ---- Triceps ----
  ['pushdown', 'Triceps pushdown', 'ترايسبس بالكابل لأسفل', 'triceps', '', 'cable', 'weight', 'Elbows stay at your sides; only your forearms move.', 'المرفقان ثابتان بجانب الجسم، ويتحرك الساعدان فقط.', 'triceps pushdown (cable)|triceps pushdown (cable - straight bar)|tricep pushdown|pushdown|cable pushdown'],
  ['pushdown-rope', 'Triceps pushdown (rope)', 'ترايسبس بالحبل', 'triceps', '', 'cable', 'weight', 'Spread the rope at the bottom and hold for a beat.', 'افتح طرفي الحبل في الأسفل وتوقف لحظة.', 'triceps rope pushdown|rope pushdown|triceps pushdown (cable - rope)'],
  ['overhead-ext-cable', 'Overhead triceps extension (cable)', 'ترايسبس خلف الرأس بالكابل', 'triceps', '', 'cable', 'weight', 'Elbows point forward, a deep stretch behind your head.', 'المرفقان للأمام، مع شد عميق خلف الرأس.', 'overhead triceps extension (cable)|cable overhead triceps extension|triceps extension (cable)'],
  ['overhead-ext-db', 'Overhead triceps extension (dumbbell)', 'ترايسبس خلف الرأس بالدمبل', 'triceps', '', 'dumbbell', 'weight', 'Hold one dumbbell in both hands and keep your ribs down.', 'أمسك دمبلًا واحدًا بكلتا اليدين، وأبقِ القفص الصدري منخفضًا.', 'triceps extension (dumbbell)|overhead triceps extension|single arm triceps extension (dumbbell)'],
  ['skullcrusher', 'Skullcrusher', 'ترايسبس مستلقيًا بالبار', 'triceps', '', 'barbell', 'weight', 'Lower to just behind your forehead, upper arms still.', 'أنزل البار إلى ما خلف الجبهة مباشرة، والعضدان ثابتان.', 'skullcrusher (barbell)|skullcrusher (dumbbell)|lying triceps extension|skull crusher|triceps extension (barbell)'],
  ['kickback', 'Triceps kickback', 'ترايسبس للخلف بالدمبل', 'triceps', '', 'dumbbell', 'weight', 'Upper arm level with your body, straighten fully.', 'العضد موازٍ للجسم، وافرد الذراع تمامًا.', 'triceps kickback (dumbbell)|triceps kickback (cable)'],
  ['triceps-machine', 'Triceps extension (machine)', 'ترايسبس بالجهاز', 'triceps', '', 'machine', 'weight', 'Line your elbows up with the machine’s hinge.', 'اجعل المرفقين بمحاذاة محور الجهاز.', 'triceps extension (machine)|seated triceps press'],
  ['bench-dip', 'Bench dip', 'غطس على المقعد', 'triceps', 'shoulders,chest', 'bodyweight', 'body', 'Hips close to the bench, elbows straight back.', 'الحوض قريب من المقعد، والمرفقان للخلف مباشرة.', 'bench dips'],

  // ---- Biceps and forearms ----
  ['curl-bb', 'Biceps curl (barbell)', 'بايسبس بالبار', 'biceps', 'forearms', 'barbell', 'weight', 'Elbows by your sides, no swinging, lower all the way.', 'المرفقان بجانب الجسم دون أرجحة، وأنزل البار بالكامل.', 'bicep curl (barbell)|barbell curl|biceps curl|bicep curl|curl'],
  ['curl-ez', 'Biceps curl (EZ bar)', 'بايسبس بالبار المتعرج', 'biceps', 'forearms', 'barbell', 'weight', 'The angled grip is easier on the wrists; keep them straight.', 'القبضة المائلة أريح للمعصم، فأبقِه مستقيمًا.', 'ez bar biceps curl|ez bar curl|bicep curl (ez bar)'],
  ['curl-db', 'Biceps curl (dumbbell)', 'بايسبس بالدمبل', 'biceps', 'forearms', 'dumbbell', 'weight', 'Turn your palms up as you lift.', 'أدر راحتي اليدين لأعلى أثناء الرفع.', 'bicep curl (dumbbell)|dumbbell curl|alternating dumbbell curl|dumbbell bicep curl'],
  ['curl-hammer', 'Hammer curl', 'بايسبس المطرقة', 'biceps', 'forearms', 'dumbbell', 'weight', 'Thumbs up the whole way, elbows still.', 'الإبهامان لأعلى طوال الحركة، والمرفقان ثابتان.', 'hammer curl (dumbbell)|hammer curl (cable)|hammer curls'],
  ['curl-incline', 'Incline curl (dumbbell)', 'بايسبس على مقعد مائل', 'biceps', '', 'dumbbell', 'weight', 'Let your arms hang behind you for a long stretch.', 'دع ذراعيك تتدليان خلفك لشد أطول.', 'seated incline curl (dumbbell)|incline curl|incline dumbbell curl'],
  ['curl-cable', 'Biceps curl (cable)', 'بايسبس بالكابل', 'biceps', 'forearms', 'cable', 'weight', 'Step back a little so the cable never goes slack.', 'ابتعد قليلًا حتى لا يرتخي الكابل.', 'bicep curl (cable)|cable curl'],
  ['curl-preacher', 'Preacher curl', 'بايسبس على مسند لاري', 'biceps', 'forearms', 'barbell', 'weight', 'Armpits on top of the pad, and don’t drop the last few degrees.', 'الإبطان أعلى المسند، ولا تُسقط الوزن في نهاية النزول.', 'preacher curl (barbell)|preacher curl (dumbbell)|preacher curl (machine)|ez bar preacher curl'],
  ['curl-machine', 'Biceps curl (machine)', 'بايسبس بالجهاز', 'biceps', 'forearms', 'machine', 'weight', 'Elbows in line with the machine’s hinge.', 'المرفقان بمحاذاة محور الجهاز.', 'bicep curl (machine)|machine curl'],
  ['curl-concentration', 'Concentration curl', 'بايسبس تركيز', 'biceps', '', 'dumbbell', 'weight', 'Elbow against your inner thigh, no shoulder movement.', 'المرفق على باطن الفخذ، دون تحريك الكتف.', 'concentration curl (dumbbell)'],
  ['curl-reverse', 'Reverse curl', 'بايسبس بقبضة معكوسة', 'forearms', 'biceps', 'barbell', 'weight', 'Palms down, wrists straight, a lighter weight.', 'راحتا اليدين لأسفل، والمعصم مستقيم، بوزن أخف.', 'reverse curl (barbell)|reverse curl (dumbbell)'],
  ['wrist-curl', 'Wrist curl', 'ثني المعصم', 'forearms', '', 'dumbbell', 'weight', 'Forearms on your thighs, move only your wrists.', 'الساعدان على الفخذين، وحرّك المعصم فقط.', 'seated palms up wrist curl|wrist curl (barbell)|wrist curls'],
  ['farmer-walk', 'Farmer’s walk', 'مشي المزارع بالأوزان', 'forearms', 'traps,abs', 'dumbbell', 'time', 'Stand tall, short quick steps, shoulders back.', 'قف مستقيمًا، بخطوات قصيرة سريعة، والكتفان للخلف.', 'farmers walk|farmer carry|farmers carry'],
  ['dead-hang', 'Dead hang', 'التعلق على العقلة', 'forearms', 'lats', 'bodyweight', 'time', 'Hang with a full grip and let your shoulders open.', 'تعلّق بقبضة كاملة، ودع كتفيك ينفتحان.', 'bar hang|hang'],

  // ---- Back ----
  ['pullup', 'Pull-up', 'العقلة بقبضة علوية', 'lats', 'biceps,upperback', 'bodyweight', 'body', 'Start from a full hang and bring your chest to the bar.', 'ابدأ من تعلق كامل، وارفع صدرك نحو العارضة.', 'pull up|pullups|pull ups|pull up (weighted)|wide pull up|عقلة'],
  ['chinup', 'Chin-up', 'العقلة بقبضة سفلية', 'lats', 'biceps,upperback', 'bodyweight', 'body', 'Palms towards you, chin over the bar, all the way down.', 'راحتا اليدين نحوك، والذقن فوق العارضة، ثم انزل بالكامل.', 'chin up|chin ups|chin up (weighted)'],
  ['pullup-assisted', 'Pull-up (assisted)', 'العقلة بمساعدة الجهاز', 'lats', 'biceps,upperback', 'machine', 'weight', 'The weight here is the help you get: less is harder.', 'الوزن هنا هو المساعدة، فكلما قلّ كان أصعب.', 'pull up (assisted)|chin up (assisted)|assisted pull up|pull up (band)'],
  ['pulldown', 'Lat pulldown', 'السحب العلوي للظهر', 'lats', 'biceps,upperback', 'cable', 'weight', 'Pull the bar to your upper chest, elbows down and back.', 'اسحب البار إلى أعلى الصدر، والمرفقان لأسفل وللخلف.', 'lat pulldown (cable)|lat pulldown (machine)|lat pull down|pulldown|wide grip lat pulldown'],
  ['pulldown-close', 'Lat pulldown (close grip)', 'السحب العلوي بقبضة ضيقة', 'lats', 'biceps,upperback', 'cable', 'weight', 'Lean back slightly and pull to your collarbones.', 'مِل للخلف قليلًا، واسحب إلى الترقوة.', 'lat pulldown - close grip (cable)|close grip lat pulldown|v-bar pulldown|reverse grip lat pulldown (cable)'],
  ['pulldown-straight', 'Straight-arm pulldown', 'سحب الكابل بذراعين مفرودتين', 'lats', 'abs', 'cable', 'weight', 'Arms almost straight, sweep the bar to your thighs.', 'الذراعان شبه مفرودتين، واسحب البار إلى الفخذين.', 'straight arm lat pulldown (cable)|straight arm pulldown|rope straight arm pulldown'],
  ['row-bb', 'Bent-over row (barbell)', 'التجديف المنحني بالبار', 'upperback', 'lats,biceps,lowerback', 'barbell', 'weight', 'Back flat, bar to your belly button, no jerking.', 'الظهر مستقيم، والبار نحو السرة، دون نتر.', 'bent over row (barbell)|barbell row|bent over row|bent-over row|rowing barbell'],
  ['row-pendlay', 'Pendlay row', 'تجديف بندلاي', 'upperback', 'lats,biceps', 'barbell', 'weight', 'Every rep starts from a dead stop on the floor.', 'تبدأ كل عدّة من توقف كامل على الأرض.', 'pendlay row (barbell)'],
  ['row-db', 'One-arm row (dumbbell)', 'التجديف بذراع واحدة بالدمبل', 'lats', 'upperback,biceps', 'dumbbell', 'weight', 'Pull your elbow to your hip, not your hand to your chest.', 'اسحب المرفق نحو الحوض، لا اليد نحو الصدر.', 'dumbbell row|single arm dumbbell row|bent over row (dumbbell)|one arm dumbbell row|one-arm dumbbell row'],
  ['row-cable', 'Seated cable row', 'التجديف الجالس بالكابل', 'upperback', 'lats,biceps', 'cable', 'weight', 'Chest up; let your shoulders reach forward, then squeeze back.', 'الصدر مرفوع، ودع كتفيك يمتدان للأمام ثم اعصرهما للخلف.', 'seated cable row - v grip (cable)|seated row|seated row (cable)|cable row|seated cable row - bar grip|seated cable row - bar wide grip'],
  ['row-machine', 'Seated row (machine)', 'التجديف بالجهاز', 'upperback', 'lats,biceps', 'machine', 'weight', 'Chest on the pad, pause with your elbows behind you.', 'الصدر على المسند، وتوقف لحظة والمرفقان خلفك.', 'seated row (machine)|iso-lateral row (machine)|machine row|iso-lateral low row'],
  ['row-chest', 'Chest-supported row', 'التجديف مع إسناد الصدر', 'upperback', 'lats,biceps', 'dumbbell', 'weight', 'Chest stays on the bench so your back does all the work.', 'يبقى الصدر على المقعد ليعمل الظهر وحده.', 'chest supported incline row (dumbbell)|incline row (dumbbell)|chest supported row'],
  ['row-tbar', 'T-bar row', 'تجديف تي بار', 'upperback', 'lats,biceps', 'barbell', 'weight', 'Hinge at the hips and keep your back flat.', 'انحنِ من الحوض، وأبقِ الظهر مستقيمًا.', 't bar row|t-bar row (machine)'],
  ['row-inverted', 'Inverted row', 'تجديف بوزن الجسم', 'upperback', 'lats,biceps', 'bodyweight', 'body', 'Body straight like a plank, chest to the bar.', 'الجسم مستقيم كاللوح، والصدر نحو البار.', 'inverted row (bodyweight)|australian pull up|bodyweight row'],
  ['row-upright-band', 'Row (band)', 'تجديف بالشريط المطاطي', 'upperback', 'lats,biceps', 'band', 'weight', 'Hold the squeeze for a second on every rep.', 'ثبّت العصر لثانية في كل عدّة.', 'band row|seated row (band)|bent over row (band)'],
  ['shrug-db', 'Shrug (dumbbell)', 'رفع الكتفين بالدمبل', 'traps', 'forearms', 'dumbbell', 'weight', 'Straight up towards your ears and hold; don’t roll.', 'ارفع مباشرة نحو الأذنين وثبّت، دون تدوير.', 'shrug|dumbbell shrug|shrugs'],
  ['shrug-bb', 'Shrug (barbell)', 'رفع الكتفين بالبار', 'traps', 'forearms', 'barbell', 'weight', 'Arms straight, a full second at the top.', 'الذراعان مفرودتان، مع ثانية كاملة في الأعلى.', 'barbell shrug|shrug (smith machine)|shrug (machine)'],
  ['back-extension', 'Back extension', 'فرد الظهر', 'lowerback', 'glutes,hamstrings', 'bodyweight', 'body', 'Bend at the hips, come up to a straight line and no further.', 'انحنِ من الحوض، واصعد حتى خط مستقيم لا أكثر.', 'back extension (hyperextension)|hyperextension|back extension (weighted hyperextension)|back extension (machine)'],
  ['superman', 'Superman', 'تمرين سوبرمان', 'lowerback', 'glutes', 'bodyweight', 'body', 'Lift chest and legs together, hold for two seconds.', 'ارفع الصدر والساقين معًا، وثبّت ثانيتين.', 'supermans'],
  ['bird-dog', 'Bird dog', 'تمرين الطائر والكلب', 'lowerback', 'abs,glutes', 'bodyweight', 'body', 'Opposite arm and leg, hips level.', 'الذراع والساق المتقابلتان، والحوض ثابت.', ''],
  ['good-morning', 'Good morning', 'انحناء صباح الخير بالبار', 'hamstrings', 'lowerback,glutes', 'barbell', 'weight', 'Soft knees, hips back, start very light.', 'الركبتان مثنيتان قليلًا، والحوض للخلف، وابدأ بوزن خفيف جدًا.', 'good morning (barbell)'],

  // ---- Deadlifts and hips ----
  ['deadlift', 'Deadlift (barbell)', 'الرفعة الميتة بالبار', 'glutes', 'hamstrings,lowerback,upperback,quads', 'barbell', 'weight', 'Bar over mid-foot, back flat, push the floor away.', 'البار فوق منتصف القدم، والظهر مستقيم، وادفع الأرض بقدميك.', 'deadlift|conventional deadlift|ديدليفت'],
  ['deadlift-sumo', 'Sumo deadlift', 'الرفعة الميتة سومو', 'glutes', 'quads,adductors,lowerback', 'barbell', 'weight', 'Wide feet, knees out over your toes, chest up.', 'القدمان متباعدتان، والركبتان للخارج فوق الأصابع، والصدر مرفوع.', 'sumo deadlift (barbell)'],
  ['deadlift-trap', 'Deadlift (trap bar)', 'الرفعة الميتة ببار الترابيز', 'glutes', 'quads,hamstrings,upperback', 'barbell', 'weight', 'Stand in the middle, handles at your sides, stand up tall.', 'قف في المنتصف والمقابض بجانبك، ثم انهض مستقيمًا.', 'deadlift (trap bar)|trap bar deadlift|hex bar deadlift'],
  ['rdl', 'Romanian deadlift (barbell)', 'الرفعة الرومانية بالبار', 'hamstrings', 'glutes,lowerback', 'barbell', 'weight', 'Hips back, soft knees, bar close to your legs until you feel the stretch.', 'ادفع الحوض للخلف مع ثني خفيف للركبتين، والبار قريب من الساقين حتى تشعر بالشد.', 'romanian deadlift|rdl|stiff leg deadlift|straight leg deadlift|barbell rdl|stiff leg deadlift (barbell)'],
  ['rdl-db', 'Romanian deadlift (dumbbell)', 'الرفعة الرومانية بالدمبل', 'hamstrings', 'glutes,lowerback', 'dumbbell', 'weight', 'Dumbbells slide down your thighs; stop at mid-shin.', 'ينزلق الدمبلان على الفخذين، وتوقف عند منتصف الساق.', 'dumbbell rdl|dumbbell romanian deadlift|stiff leg deadlift (dumbbell)'],
  ['rdl-single', 'Single-leg deadlift', 'الرفعة الميتة بساق واحدة', 'hamstrings', 'glutes,lowerback', 'dumbbell', 'weight', 'Hips square to the floor, hold on to something at first.', 'الحوض موازٍ للأرض، واستند إلى شيء في البداية.', 'single leg romanian deadlift (dumbbell)|single leg deadlift|single leg romanian deadlift (barbell)'],
  ['hip-thrust', 'Hip thrust (barbell)', 'دفع الحوض بالبار', 'glutes', 'hamstrings', 'barbell', 'weight', 'Shoulder blades on the bench, chin tucked, squeeze at the top.', 'لوحا الكتف على المقعد، والذقن للداخل، واعصر الأرداف في الأعلى.', 'hip thrust|barbell hip thrust|hip thrust (smith machine)'],
  ['hip-thrust-machine', 'Hip thrust (machine)', 'دفع الحوض بالجهاز', 'glutes', 'hamstrings', 'machine', 'weight', 'Shins straight up at the top, a second’s pause.', 'الساقان عموديتان في الأعلى، مع توقف ثانية.', 'hip thrust (machine)'],
  ['glute-bridge', 'Glute bridge', 'جسر الأرداف', 'glutes', 'hamstrings', 'bodyweight', 'body', 'Heels close to you, push up until hips and knees line up.', 'الكعبان قريبان منك، وارفع حتى يستقيم الحوض مع الركبتين.', 'glute bridges|single leg glute bridge'],
  ['glute-kickback', 'Glute kickback (cable)', 'ركل الأرداف للخلف بالكابل', 'glutes', 'hamstrings', 'cable', 'weight', 'Lean on the frame, move from the hip, no arching.', 'استند إلى الجهاز، وحرّك من الحوض دون تقويس الظهر.', 'glute kickback (machine)|cable kickback|glute kickback on floor|standing cable glute kickbacks'],
  ['hip-abduction', 'Hip abduction (machine)', 'إبعاد الفخذين بالجهاز', 'glutes', '', 'machine', 'weight', 'Sit tall, open wide, close slowly.', 'اجلس مستقيمًا، وافتح للنهاية، وأغلق ببطء.', 'hip abductor (machine)|hip abduction|abductor machine'],
  ['hip-adduction', 'Hip adduction (machine)', 'ضم الفخذين بالجهاز', 'adductors', '', 'machine', 'weight', 'Start from a stretch you can control.', 'ابدأ من مدى شد يمكنك التحكم فيه.', 'hip adductor (machine)|hip adduction|adductor machine'],
  ['kb-swing', 'Kettlebell swing', 'أرجحة الكيتل بيل', 'glutes', 'hamstrings,lowerback,shoulders', 'kettlebell', 'weight', 'Snap your hips; your arms only guide the bell.', 'القوة من دفعة الحوض، والذراعان للتوجيه فقط.', 'kettlebell swings|swing'],
  ['step-up', 'Step-up', 'الصعود على الصندوق', 'glutes', 'quads,hamstrings', 'dumbbell', 'weight', 'Push through the top foot, not off the floor.', 'ادفع بالقدم التي على الصندوق، لا من الأرض.', 'step up|dumbbell step up|step ups'],

  // ---- Legs ----
  ['squat', 'Squat (barbell)', 'السكوات بالبار', 'quads', 'glutes,hamstrings,lowerback', 'barbell', 'weight', 'Brace, sit between your heels, knees over your toes.', 'شد بطنك، وانزل بين كعبيك، والركبتان فوق الأصابع.', 'squat|back squat|barbell squat|squats|سكوات|قرفصاء'],
  ['squat-front', 'Front squat', 'السكوات الأمامي', 'quads', 'glutes,abs', 'barbell', 'weight', 'Elbows high, chest up, bar resting on your shoulders.', 'المرفقان مرفوعان والصدر لأعلى، والبار على الكتفين.', 'front squat (barbell)'],
  ['squat-smith', 'Squat (Smith machine)', 'السكوات بجهاز سميث', 'quads', 'glutes,hamstrings', 'machine', 'weight', 'Feet a little ahead of the bar.', 'القدمان متقدمتان قليلًا عن البار.', 'smith machine squat'],
  ['squat-goblet', 'Goblet squat', 'سكوات الكأس بالدمبل', 'quads', 'glutes,abs', 'dumbbell', 'weight', 'Hold the weight at your chest, elbows inside your knees.', 'أمسك الوزن عند الصدر، والمرفقان داخل الركبتين.', 'goblet squat (dumbbell)|goblet squat (kettlebell)|squat (dumbbell)|dumbbell squat'],
  ['squat-box', 'Box squat', 'السكوات على الصندوق', 'quads', 'glutes,hamstrings', 'barbell', 'weight', 'Touch the box lightly; don’t drop onto it.', 'المس الصندوق بخفة ولا تسقط عليه.', 'box squat (barbell)'],
  ['squat-hack', 'Hack squat (machine)', 'هاك سكوات بالجهاز', 'quads', 'glutes', 'machine', 'weight', 'Back flat on the pad, as deep as your heels stay down.', 'الظهر ملاصق للمسند، وانزل بقدر ما يبقى الكعبان ثابتين.', 'hack squat|hack squat (machine)|pendulum squat (machine)'],
  ['squat-body', 'Squat (bodyweight)', 'السكوات بوزن الجسم', 'quads', 'glutes,hamstrings', 'bodyweight', 'body', 'Heels down, arms forward for balance.', 'الكعبان على الأرض، والذراعان للأمام للتوازن.', 'bodyweight squat|air squat|squat (bodyweight)'],
  ['squat-jump', 'Jump squat', 'سكوات مع القفز', 'quads', 'glutes,calves', 'bodyweight', 'body', 'Land softly and go straight into the next one.', 'اهبط بنعومة وانتقل مباشرة إلى التالية.', 'jump squats|squat jump'],
  ['leg-press', 'Leg press', 'ضغط الساقين بالجهاز', 'quads', 'glutes,hamstrings', 'machine', 'weight', 'Lower until your hips are about to lift, and don’t lock your knees.', 'أنزل حتى يوشك الحوض على الارتفاع، ولا تفرد الركبتين تمامًا.', 'leg press (machine)|leg press horizontal (machine)|seated leg press'],
  ['lunge', 'Lunge (dumbbell)', 'الطعن بالدمبل', 'quads', 'glutes,hamstrings', 'dumbbell', 'weight', 'A long step, back knee just above the floor.', 'خطوة طويلة، والركبة الخلفية فوق الأرض مباشرة.', 'lunge|lunges|dumbbell lunge|reverse lunge (dumbbell)|reverse lunge'],
  ['lunge-walking', 'Walking lunge', 'الطعن مشيًا', 'quads', 'glutes,hamstrings', 'dumbbell', 'weight', 'Stay tall and push through the front heel.', 'حافظ على استقامتك، وادفع بالكعب الأمامي.', 'walking lunge (dumbbell)|walking lunges'],
  ['lunge-bb', 'Lunge (barbell)', 'الطعن بالبار', 'quads', 'glutes,hamstrings', 'barbell', 'weight', 'Step back rather than forward if your knees complain.', 'ارجع خطوة للخلف بدل الأمام إن آلمتك ركبتاك.', 'barbell lunge|reverse lunge (barbell)'],
  ['lunge-body', 'Lunge (bodyweight)', 'الطعن بوزن الجسم', 'quads', 'glutes,hamstrings', 'bodyweight', 'body', 'Both knees at about 90° at the bottom.', 'الركبتان بزاوية 90° تقريبًا في الأسفل.', 'bodyweight lunge|lunge (bodyweight)'],
  ['split-squat', 'Bulgarian split squat', 'السكوات البلغاري', 'quads', 'glutes,hamstrings', 'dumbbell', 'weight', 'Back foot on a bench, most of the weight on the front leg.', 'القدم الخلفية على مقعد، ومعظم الوزن على الساق الأمامية.', 'bulgarian split squat (dumbbell)|split squat|split squat (dumbbell)'],
  ['leg-extension', 'Leg extension', 'فرد الساقين بالجهاز', 'quads', '', 'machine', 'weight', 'Squeeze at the top, a slow three seconds down.', 'اعصر في الأعلى، وأنزل ببطء في ثلاث ثوانٍ.', 'leg extension (machine)|leg extensions|quad extension'],
  ['leg-curl-lying', 'Lying leg curl', 'ثني الساقين مستلقيًا', 'hamstrings', 'calves', 'machine', 'weight', 'Hips pressed into the pad the whole time.', 'الحوض ملاصق للمسند طوال الوقت.', 'lying leg curl (machine)|leg curl|hamstring curl'],
  ['leg-curl-seated', 'Seated leg curl', 'ثني الساقين جالسًا', 'hamstrings', 'calves', 'machine', 'weight', 'Lock the thigh pad down, then curl all the way under.', 'ثبّت مسند الفخذ، ثم اثنِ الساقين بالكامل للأسفل.', 'seated leg curl (machine)'],
  ['nordic', 'Nordic hamstring curl', 'ثني نورديك للخلفية', 'hamstrings', 'glutes', 'bodyweight', 'body', 'Lower as slowly as you can; push back up with your hands.', 'انزل بأبطأ ما تستطيع، وعُد بمساعدة يديك.', 'nordic hamstrings curls|nordic curl'],
  ['calf-standing', 'Standing calf raise', 'رفع السمانة واقفًا', 'calves', '', 'machine', 'weight', 'A full stretch at the bottom and a pause at the top.', 'شد كامل في الأسفل وتوقف في الأعلى.', 'standing calf raise (machine)|calf raise|standing calf raise (barbell)|standing calf raise (dumbbell)|standing calf raise (smith)|calf raises'],
  ['calf-seated', 'Seated calf raise', 'رفع السمانة جالسًا', 'calves', '', 'machine', 'weight', 'Pause for two seconds in the stretch.', 'توقف ثانيتين عند الشد.', 'seated calf raise (machine)|seated calf raise (plate loaded)'],
  ['calf-press', 'Calf press (leg press)', 'دفع السمانة على جهاز الساقين', 'calves', '', 'machine', 'weight', 'Balls of your feet on the edge, knees almost straight.', 'مقدمة القدم على الحافة، والركبتان شبه مفرودتين.', 'calf press on leg press|calf press (machine)|calf extension (machine)'],
  ['calf-body', 'Calf raise (bodyweight)', 'رفع السمانة بوزن الجسم', 'calves', '', 'bodyweight', 'body', 'On a step, one leg at a time when it gets easy.', 'على درجة، وبساق واحدة عندما يصبح سهلًا.', 'standing calf raise|single leg standing calf raise|bodyweight calf raise'],
  ['wall-sit', 'Wall sit', 'الجلوس على الحائط', 'quads', 'glutes', 'bodyweight', 'time', 'Thighs level with the floor, back flat on the wall.', 'الفخذان موازيان للأرض، والظهر ملاصق للحائط.', 'wall sits'],
  ['sissy-squat', 'Sissy squat', 'سيسي سكوات', 'quads', '', 'bodyweight', 'body', 'Hold on to something and lean back as your knees travel forward.', 'استند إلى شيء، ومِل للخلف مع تقدم ركبتيك.', 'sissy squat (weighted)'],
  ['clean', 'Power clean', 'الكلين بالبار', 'glutes', 'quads,hamstrings,traps,shoulders', 'barbell', 'weight', 'Jump the bar up, then catch it on your shoulders.', 'ارفع البار بدفعة قفز، ثم التقطه على كتفيك.', 'clean|power clean (barbell)|hang clean|clean (barbell)'],
  ['clean-jerk', 'Clean and jerk', 'الكلين والنتر', 'glutes', 'quads,shoulders,traps', 'barbell', 'weight', 'Settle on your feet before you drive the bar overhead.', 'ثبّت قدميك قبل دفع البار فوق الرأس.', 'clean and jerk (barbell)|clean & jerk'],
  ['snatch', 'Snatch', 'الخطف بالبار', 'glutes', 'quads,shoulders,traps', 'barbell', 'weight', 'A wide grip and a bar that stays close to your body.', 'قبضة واسعة، وبار قريب من الجسم.', 'snatch (barbell)|power snatch'],
  ['thruster', 'Thruster', 'سكوات مع ضغط الكتف', 'quads', 'shoulders,glutes,triceps', 'barbell', 'weight', 'Use the drive out of the squat to start the press.', 'استخدم دفعة الصعود من السكوات لبدء الضغط.', 'thruster (barbell)|thruster (dumbbell)|thruster (kettlebell)'],

  // ---- Core ----
  ['plank', 'Plank', 'اللوح (بلانك)', 'abs', 'lowerback,shoulders', 'bodyweight', 'time', 'Squeeze your glutes, ribs down, look at the floor.', 'شد الأرداف، وأنزل القفص الصدري، وانظر إلى الأرض.', 'planks|بلانك'],
  ['plank-side', 'Side plank', 'اللوح الجانبي', 'abs', 'shoulders', 'bodyweight', 'time', 'Hips high, elbow under your shoulder.', 'الحوض مرفوع، والمرفق تحت الكتف.', 'side planks'],
  ['crunch', 'Crunch', 'تمرين البطن (كرانش)', 'abs', '', 'bodyweight', 'body', 'Bring your ribs to your hips; don’t pull on your neck.', 'قرّب أضلاعك من الحوض، ولا تشد رقبتك.', 'crunches|crunch (weighted)'],
  ['crunch-cable', 'Cable crunch', 'بطن بالكابل', 'abs', '', 'cable', 'weight', 'Kneel, hips still, curl your spine down.', 'اجثُ مع ثبات الحوض، واثنِ عمودك الفقري لأسفل.', 'cable crunch (kneeling)|kneeling cable crunch'],
  ['crunch-machine', 'Crunch (machine)', 'بطن بالجهاز', 'abs', '', 'machine', 'weight', 'Move from your stomach, not your arms.', 'الحركة من البطن لا من الذراعين.', 'crunch (machine)|ab crunch machine'],
  ['crunch-bicycle', 'Bicycle crunch', 'بطن الدراجة', 'abs', '', 'bodyweight', 'body', 'Slowly, shoulder to opposite knee.', 'ببطء، الكتف نحو الركبة المقابلة.', 'bicycle crunches'],
  ['situp', 'Sit-up', 'الجلوس من الرقود', 'abs', '', 'bodyweight', 'body', 'Roll up one bit of your back at a time.', 'ارفع ظهرك جزءًا بعد جزء.', 'sit up|sit ups|sit up (weighted)|decline crunch|decline sit up'],
  ['leg-raise', 'Lying leg raise', 'رفع الساقين مستلقيًا', 'abs', '', 'bodyweight', 'body', 'Lower back pressed into the floor.', 'أسفل الظهر ملاصق للأرض.', 'leg raise|leg raises|lying leg raises'],
  ['leg-raise-hanging', 'Hanging leg raise', 'رفع الساقين معلقًا', 'abs', 'forearms', 'bodyweight', 'body', 'Curl your hips up at the top, no swinging.', 'اثنِ الحوض لأعلى في النهاية، دون أرجحة.', 'hanging knee raise|knee raise|knee raise parallel bars|leg raise parallel bars|hanging leg raises'],
  ['russian-twist', 'Russian twist', 'اللفة الروسية', 'abs', '', 'bodyweight', 'body', 'Turn your chest, not just your hands.', 'أدر صدرك لا يديك فقط.', 'russian twist (weighted)|russian twist (bodyweight)|russian twists'],
  ['ab-wheel', 'Ab wheel rollout', 'عجلة البطن', 'abs', 'lats,lowerback', 'other', 'body', 'Only as far as your back stays flat.', 'لا تمتد أبعد مما يبقى معه ظهرك مستقيمًا.', 'ab wheel|ab rollout'],
  ['mountain-climber', 'Mountain climber', 'تسلق الجبل', 'abs', 'shoulders,cardio', 'bodyweight', 'time', 'Hips low, quick knees.', 'الحوض منخفض، والركبتان سريعتان.', 'mountain climbers'],
  ['dead-bug', 'Dead bug', 'تمرين الحشرة الميتة', 'abs', '', 'bodyweight', 'body', 'Breathe out as arm and leg reach away.', 'ازفر أثناء مد الذراع والساق.', 'dead bugs'],
  ['hollow-hold', 'Hollow hold', 'ثبات التقوس', 'abs', '', 'bodyweight', 'time', 'Lower back on the floor; raise your legs if it lifts.', 'أسفل الظهر على الأرض، وارفع ساقيك أكثر إن ارتفع.', 'hollow body hold'],
  ['toes-to-bar', 'Toes to bar', 'لمس العارضة بالقدمين', 'abs', 'lats,forearms', 'bodyweight', 'body', 'Pull down on the bar as your feet come up.', 'اسحب العارضة لأسفل مع صعود قدميك.', 'toes-to-bar'],
  ['woodchop', 'Cable woodchop', 'تمرين الحطاب بالكابل', 'abs', 'shoulders', 'cable', 'weight', 'Turn through your hips and ribs together.', 'لفّ الحوض والقفص الصدري معًا.', 'cable twist (down to up)|cable twist (up to down)|wood chop|torso rotation (machine)'],
  ['pallof', 'Pallof press', 'ضغط بالوف', 'abs', '', 'cable', 'weight', 'Don’t let the cable turn you.', 'لا تدع الكابل يلفّ جسمك.', ''],

  // ---- Bands and full body ----
  ['band-pull-apart', 'Band pull-apart', 'فتح الشريط المطاطي', 'upperback', 'shoulders', 'band', 'body', 'Arms straight, pull the band to your chest.', 'الذراعان مفرودتان، واسحب الشريط نحو الصدر.', 'band pullaparts|band pull aparts'],
  ['band-lateral-walk', 'Lateral band walk', 'المشي الجانبي بالشريط', 'glutes', '', 'band', 'body', 'Stay low and keep the band tight.', 'ابقَ منخفضًا وحافظ على شد الشريط.', 'lateral band walks'],
  ['burpee', 'Burpee', 'بيربي', 'cardio', 'chest,quads,abs', 'bodyweight', 'body', 'A steady pace beats a fast start.', 'إيقاع ثابت خير من بداية سريعة.', 'burpees'],
  ['jumping-jack', 'Jumping jacks', 'القفز مع فتح الذراعين', 'cardio', 'calves,shoulders', 'bodyweight', 'time', 'Light on your feet, arms all the way up.', 'بخفة على قدميك، والذراعان لأعلى بالكامل.', 'jumping jack'],
  ['box-jump', 'Box jump', 'القفز على الصندوق', 'quads', 'glutes,calves', 'bodyweight', 'body', 'Land softly, step down.', 'اهبط بنعومة وانزل خطوة.', 'box jumps'],
  ['wall-ball', 'Wall ball', 'رمي الكرة على الحائط', 'quads', 'shoulders,glutes', 'other', 'weight', 'Catch and sink into the next squat.', 'التقط الكرة وانزل مباشرة في السكوات التالي.', 'wall balls'],
  ['turkish-getup', 'Turkish get-up', 'النهوض التركي', 'abs', 'shoulders,glutes', 'kettlebell', 'weight', 'Eyes on the bell until you’re standing.', 'عيناك على الوزن حتى تقف.', 'turkish get up'],
  ['battle-ropes', 'Battle ropes', 'حبال القتال', 'cardio', 'shoulders,abs', 'other', 'time', 'Knees soft, waves from the shoulders.', 'الركبتان مثنيتان قليلًا، والموجات من الكتفين.', 'battle rope'],
  ['jump-rope', 'Jump rope', 'نط الحبل', 'cardio', 'calves', 'other', 'time', 'Small hops, wrists do the turning.', 'قفزات صغيرة، والدوران من المعصم.', 'skipping rope|skipping'],

  // ---- Cardio ----
  ['run', 'Run', 'الجري', 'cardio', 'calves,quads,hamstrings', 'other', 'cardio', 'You should be able to talk on most runs.', 'في معظم الجري ينبغي أن تستطيع الكلام.', 'running|jog|jogging|outdoor run'],
  ['treadmill', 'Treadmill', 'جهاز المشي الكهربائي', 'cardio', 'calves,quads', 'machine', 'cardio', 'A 1% incline is close to running outside.', 'ميل 1% قريب من الجري في الخارج.', 'treadmill run|running (treadmill)|indoor run'],
  ['walk', 'Walk', 'المشي', 'cardio', 'calves', 'other', 'cardio', 'Brisk enough to warm you up.', 'بسرعة تكفي لتدفئتك.', 'walking|incline walk'],
  ['hike', 'Hike', 'المشي الجبلي', 'cardio', 'glutes,quads,calves', 'other', 'cardio', 'Short steps uphill, poles help on the way down.', 'خطوات قصيرة صعودًا، والعصي تساعد نزولًا.', 'hiking'],
  ['cycle', 'Cycling', 'ركوب الدراجة', 'cardio', 'quads,glutes', 'other', 'cardio', 'Knee almost straight at the bottom of the pedal.', 'الركبة شبه مفرودة في أسفل الدواسة.', 'bike|ride|biking|outdoor cycling'],
  ['bike', 'Stationary bike', 'الدراجة الثابتة', 'cardio', 'quads,glutes', 'machine', 'cardio', 'Set the seat at hip height.', 'اضبط المقعد عند ارتفاع الحوض.', 'spinning|cycling (indoor)|indoor cycling|air bike'],
  ['row-erg', 'Rowing machine', 'جهاز التجديف', 'cardio', 'upperback,quads,hamstrings', 'machine', 'cardio', 'Legs first, then back, then arms.', 'الساقان أولًا، ثم الظهر، ثم الذراعان.', 'rowing (machine)|rowing|row|rower'],
  ['elliptical', 'Elliptical', 'جهاز الإليبتيكال', 'cardio', 'quads,glutes', 'machine', 'cardio', 'Push and pull the handles too.', 'ادفع المقابض واسحبها أيضًا.', 'elliptical trainer|cross trainer|elliptical machine'],
  ['stairs', 'Stair machine', 'جهاز صعود الدرج', 'cardio', 'glutes,quads,calves', 'machine', 'cardio', 'Don’t hang on the rails.', 'لا تتكئ على المقابض.', 'stair machine (steps)|stair machine (floors)|stairmaster|climbing stairs|stair climber'],
  ['swim', 'Swimming', 'السباحة', 'cardio', 'lats,shoulders', 'other', 'cardio', 'Long strokes, breathe on both sides.', 'ضربات طويلة، وتنفّس من الجانبين.', 'swim'],
  ['football', 'Football', 'كرة القدم', 'cardio', 'quads,hamstrings,calves', 'other', 'time', 'Warm up your hips and hamstrings first.', 'سخّن الحوض والخلفية أولًا.', 'soccer'],
  ['basketball', 'Basketball', 'كرة السلة', 'cardio', 'quads,calves', 'other', 'time', 'A few easy jumps before the game.', 'بعض القفزات الخفيفة قبل اللعب.', ''],
  ['padel', 'Padel and tennis', 'البادل والتنس', 'cardio', 'shoulders,quads', 'other', 'time', 'Loosen your shoulders and wrists before serving.', 'سخّن الكتف والمعصم قبل الإرسال.', 'padel|tennis|squash|racket sports'],
  ['boxing', 'Boxing', 'الملاكمة', 'cardio', 'shoulders,abs', 'other', 'time', 'Turn your hips into every punch.', 'لفّ حوضك مع كل لكمة.', 'kickboxing|muay thai|mma'],
  ['hiit', 'HIIT', 'تمارين عالية الشدة', 'cardio', '', 'other', 'time', 'Hard means hard; make the rests real rests.', 'الشدة تعني الشدة، والراحة راحة حقيقية.', 'interval training|circuit'],
  ['yoga', 'Yoga', 'اليوغا', 'cardio', '', 'other', 'time', 'Breathe through the nose and never force a stretch.', 'تنفّس من الأنف، ولا تجبر جسمك على الشد.', ''],
  ['pilates', 'Pilates', 'البيلاتس', 'cardio', 'abs', 'other', 'time', 'Small, slow and controlled.', 'حركات صغيرة وبطيئة ومتحكم فيها.', ''],
  ['stretch', 'Stretching', 'الإطالة', 'cardio', '', 'other', 'time', 'Hold each one for about 30 seconds.', 'ثبّت كل وضع نحو 30 ثانية.', 'stretching session|warm up|mobility'],
];

export const LIBRARY: Exercise[] = ROWS.map(([id, name, ar, muscle, also, equip, kind, tip, tipAr, aka]) => ({
  id, name, ar, muscle, also: (also ? also.split(',') : []) as Muscle[], equip, kind, tip, tipAr, aka: aka ? aka.split('|') : [],
}));

const BY_ID = new Map(LIBRARY.map((e) => [e.id, e]));

/** A name with its case, punctuation, hyphens and doubled spaces ignored: "Pull up" is "Pull-up". */
export const normName = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[\u064b-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const BY_NAME = new Map<string, Exercise>();
for (const e of LIBRARY) for (const n of [e.name, e.ar]) if (!BY_NAME.has(normName(n))) BY_NAME.set(normName(n), e);
// Real names first, so another exercise's nickname never takes one over.
for (const e of LIBRARY) for (const n of e.aka) if (n && !BY_NAME.has(normName(n))) BY_NAME.set(normName(n), e);

/** One of the person's own exercises, in the library's shape. */
export function fromCustom(c: CustomExercise): Exercise {
  return { id: c.id, name: c.name, ar: c.name, muscle: c.muscle as Muscle, also: (c.also || []) as Muscle[], equip: c.equip as Equipment, kind: c.kind as ExKind, tip: c.note || '', tipAr: c.note || '', aka: [], custom: true };
}

/** The library with the person's own exercises first. */
export const allExercises = (custom: CustomExercise[] | undefined): Exercise[] => [...(custom || []).map(fromCustom), ...LIBRARY];

/**
 * The exercise a set belongs to: by id, else by the name it was typed with, so
 * sets from before the library ("Bench press", "بنش") join its history.
 */
export function findExercise(ref: { id?: string | null; ex: string }, custom?: CustomExercise[]): Exercise | null {
  if (ref.id) {
    const lib = BY_ID.get(ref.id);
    if (lib) return lib;
    const own = custom?.find((c) => c.id === ref.id);
    if (own) return fromCustom(own);
  }
  const n = normName(ref.ex);
  if (!n) return null;
  const own = custom?.find((c) => normName(c.name) === n);
  return own ? fromCustom(own) : BY_NAME.get(n) ?? null;
}

/** What tells one exercise's sets from another's, whatever name they were saved under. */
export function exerciseKey(ref: { id?: string | null; ex: string }, custom?: CustomExercise[]): string {
  return findExercise(ref, custom)?.id ?? (ref.id || `n:${normName(ref.ex)}`);
}

/** Its name in the app's language. */
export const exerciseName = (e: Pick<Exercise, 'name' | 'ar'>): string => (getLang() === 'ar' ? e.ar : e.name);

/** A set's exercise, named in the app's language; a name that isn't in the library shows as typed. */
export function setName(ref: { id?: string | null; ex: string }, custom?: CustomExercise[]): string {
  const e = findExercise(ref, custom);
  return e ? exerciseName(e) : ref.ex;
}

export const exerciseTip = (e: Pick<Exercise, 'tip' | 'tipAr'>): string => (getLang() === 'ar' ? e.tipAr : e.tip);

/** Library search: every word must be somewhere in its names, muscle or equipment. */
export function searchExercises(list: Exercise[], q: string, words: (e: Exercise) => string = () => ''): Exercise[] {
  const parts = normName(q).split(' ').filter(Boolean);
  if (!parts.length) return list;
  const scored: { e: Exercise; s: number }[] = [];
  for (const e of list) {
    const names = [normName(e.name), normName(e.ar)];
    const aka = e.aka.map(normName);
    const hay = [...names, ...aka, normName(words(e))].join(' ');
    if (!parts.every((p) => hay.includes(p))) continue;
    // Its name, then a word in its name, then a word it's also known by. Last,
    // letters inside a word: "run" is in "crunch".
    const first = parts.join(' ');
    const word = (n: string) => ` ${n}`.includes(` ${first}`);
    scored.push({ e, s: names.some((n) => n.startsWith(first)) ? 0 : names.some(word) ? 1 : aka.some(word) ? 2 : parts.every((p) => ` ${hay}`.includes(` ${p}`)) ? 3 : 4 });
  }
  return scored.sort((a, b) => a.s - b.s).map((x) => x.e);
}
