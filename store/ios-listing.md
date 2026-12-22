# App Store listing

Everything App Store Connect asks for on the app's version page, in English
(the primary language) and Arabic (add it under *App Information → Localizable
Information → Arabic*). Paste it as it is. Each limit is Apple's, and
`web/src/__tests__/storeListing.test.ts` fails if a field runs over.

The iPhone can't read text messages, so nothing here, and no picture, mentions
bank messages (audit IA-10). Money on the iPhone is logged by hand, with Siri or
the Action button, and the copy says what is true there: Safe to spend,
budgets and bills.

The images are in this folder:

| Field | File | Size |
| --- | --- | --- |
| App icon | from the app's asset catalog (`brand/icon.svg`) | 1024 × 1024 |
| iPhone 6.9-inch screenshots (upload in order) | `ios/en/01-today.png` … `ios/en/05-week.png`, and the same names in `ios/ar/` | 1320 × 2868 |

App Store Connect scales the 6.9-inch set down for smaller iPhones. Make them
again with `node tools/store/shots.mjs` after any change to a screen they show.

In order: Your day, at a glance · Know what's safe to spend · Habits that
bend, not break · Sleep, straight from Apple Health · Your week, in one minute.

The links it asks for:

| Field | Where | Value |
| --- | --- | --- |
| Support URL | the version page, for each language | https://orpitapp.com/support (Arabic: https://orpitapp.com/support?lang=ar) |
| Marketing URL | the version page, optional | https://orpitapp.com |
| Privacy Policy URL | App Privacy | https://orpitapp.com/privacy (Arabic: https://orpitapp.com/privacy?lang=ar) |

---

## English (en-US)

**Name** (30 max)

```
Orpit: Your Day, Tracked
```

**Subtitle** (30 max)

```
Habits, money, sleep, to-dos
```

**Promotional text** (170 max)

```
Today on one screen: the habits due, the tasks running late, what's safe to spend and how you slept. Tick things off in one tap, and habits from a widget.
```

**Keywords** (100 bytes max, so about 50 Arabic letters; commas, no spaces, none of the words already in the name)

```
habit,tracker,budget,expense,spending,sleep,workout,todo,routine,streak,planner,health,goals
```

**Description** (4,000 max)

```
Orpit shows what today needs and lets you log it in one tap: your habits, to-dos, workouts, sleep and money in one place.

TODAY
• Habits due, then late and due tasks, then what's safe to spend and last night's sleep, on one screen
• Tick a habit straight from the Home Screen widget, without opening the app
• Say "Log an expense in Orpit" to Siri, or put it on the Action button

HABITS
• Weekly targets: a week counts at 70%, so one slow day doesn't break your run
• Plan when and where each habit happens
• A steps habit ticks itself the day Apple Health says you reached your goal

MONEY
• Safe to spend: what's left this month after the bills still to come, and what that is per day
• Budgets that warn you before you go over, not after
• Subscriptions and bills spotted in your payments, with a reminder before each one
• Several accounts and currencies, converted at the day's rate

WORKOUTS AND SLEEP
• Steps, sleep and workouts read from Apple Health, so you don't log them twice. Orpit only reads; it changes nothing in Health
• Or log workouts with sets, distance and time, and nights with how rested you felt

SEE HOW IT ADDS UP
• Trends: week, month and year views. Tap any bar for what's behind it
• Last 7 days: one minute to look back, and one thing to aim for next

PRIVATE BY DEFAULT
• No ads, no third-party analytics, and your data is never sold
• Open Orpit with Face ID, Touch ID or your passcode
• Export everything, or delete your account at any time

In English and Arabic, with a full right-to-left layout.
```

---

## Arabic (ar-SA)

**Name** (30 max)

```
Orpit: تتبّع يومك
```

**Subtitle** (30 max)

```
العادات والمال والنوم والمهام
```

**Promotional text** (170 max)

```
يومك في شاشة واحدة: العادات المستحقة، والمهام المتأخرة، والمتاح للإنفاق، وكيف نمت. أنجزها بلمسة واحدة، وعاداتك من أداة على الشاشة الرئيسية.
```

**Keywords** (100 bytes max: an Arabic letter takes two)

```
عادات,متتبع,ميزانية,مصروفات,نوم,تمارين,مهام,روتين,صحة
```

**Description** (4,000 max)

```
يعرض Orpit ما يحتاجه يومك ويتيح لك تسجيله بلمسة واحدة: عاداتك ومهامك وتمارينك ونومك وأموالك في مكان واحد.

اليوم
• العادات المستحقة، ثم المهام المتأخرة والمستحقة، ثم المتاح للإنفاق ونوم الليلة الماضية، في شاشة واحدة
• أنجز عادة من أداة الشاشة الرئيسية مباشرة، دون أن تفتح التطبيق
• قل لـ Siri «سجّل مصروفًا في Orpit»، أو اجعله على زر الإجراءات

العادات
• أهداف أسبوعية: الأسبوع يُحسب عند 70%، فلا يكسر يوم بطيء سلسلتك
• خطط متى وأين تؤدي كل عادة
• عادة الخطوات تُنجَز وحدها يوم يُظهر تطبيق صحتي أنك بلغت هدفك

المال
• المتاح للإنفاق: ما تبقى هذا الشهر بعد الفواتير القادمة، وكم يعني ذلك في اليوم
• ميزانيات تنبّهك قبل أن تتجاوزها، لا بعدها
• اشتراكات وفواتير تُكتشف من مدفوعاتك، مع تذكير قبل كل واحدة
• حسابات وعملات متعددة تُحوَّل بسعر اليوم

التمارين والنوم
• الخطوات والنوم والتمارين تُقرأ من تطبيق صحتي، فلا تسجّلها مرتين. Orpit يقرأ فقط ولا يغيّر شيئًا في صحتي
• أو سجّل تمارينك بالمجموعات والمسافة والوقت، ونومك ومدى شعورك بالراحة

شاهد كيف يتراكم كل شيء
• الاتجاهات: عرض أسبوعي وشهري وسنوي، والمس أي عمود لترى ما وراءه
• آخر 7 أيام: دقيقة لتنظر إلى ما مضى، وهدف واحد للأسبوع القادم

خاص من البداية
• بلا إعلانات، وبلا أدوات تحليل لأطراف ثالثة، ولا تُباع بياناتك أبدًا
• افتح Orpit ببصمة الوجه أو الإصبع أو برمز هاتفك
• صدّر كل بياناتك، أو احذف حسابك في أي وقت

بالعربية والإنجليزية، مع واجهة كاملة من اليمين إلى اليسار.
```
