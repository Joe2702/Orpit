# Store listing

Everything Play Console asks for under **Grow → Store presence → Main store
listing**, in English (the default) and Arabic (add it under *Manage
translations → Add your own translations → Arabic*). Paste it as it is. Each
limit is Play's; every field here is under it.

The images are in this folder:

| Field | File | Size |
| --- | --- | --- |
| App icon | `icon-512.png` | 512 × 512 |
| Feature graphic | `en/feature-graphic.png`, `ar/feature-graphic.png` | 1024 × 500 |
| Phone screenshots (upload in order) | `en/screenshot-1-today.png` … `en/screenshot-6-week.png`, and the same names in `ar/` | 1080 × 1920 |

The icon comes from `brand/icon.svg` (`node tools/brand/render-icons.mjs`).
The screenshots and the feature graphic are photographed from the current
build by `node tools/store/shots.mjs`, which also makes the App Store set
(`ios/`, see `ios-listing.md`). Run it again after any change to a screen
they show, so the pictures never fall behind the app. They use the web
demo's sample data, so no real person's money is in them.

In order: Your day, at a glance (Today) · Spending, logged for you (bank
messages, the one frame about them) · Habits that bend, not break · Know
what's safe to spend (Money) · Sleep, straight from Health Connect · Your
week, in one minute.

---

## English (en-US)

**App name** (30 max)

```
Orpit: Your Day, Tracked
```

A job, not a list of nouns: the short description and the first lines below
name the areas.

**Short description** (80 max)

```
Habits, to-dos, sleep and money. Spending tracked from your bank SMS.
```

Play asks for the SMS purpose to be prominent (`PLAY_SMS.md`), so the short
description and the first paragraph say it. The App Store copy never does:
the iPhone can't read messages (`ios-listing.md`).

**Full description** (4,000 max)

```
Orpit shows what today needs and lets you log it in one tap: your habits, to-dos, workouts, sleep and money in one place.

Turn on bank messages and Orpit tracks your spending for you. Every card payment, transfer and salary alert from your bank or mobile wallet becomes a transaction in the right account, with the balance your bank reported. The messages are read on your phone, and their text never leaves it.

MONEY
• Spending from bank and wallet messages, or added by hand in a few taps
• Safe to spend: what's left this month after the bills still to come, and what that is per day
• Budgets that warn you before you go over, not after
• Subscriptions and bills spotted in your payments, with a reminder before each one
• Goals that follow a real account, and your net worth across all of them
• Several currencies, converted at the day's rate

TODAY
• Habits due, then late and due tasks, then what's safe to spend and last night's sleep, on one screen
• Tick a habit or a task in one tap, and see your day at a glance on a home-screen widget

HABITS
• Weekly targets: a week counts at 70%, so one slow day doesn't break your run
• Plan when and where each habit happens

TO-DO
• Lists for school, work or anything else, with due dates and notes

WORKOUTS AND SLEEP
• Steps, sleep and workouts read from Health Connect, so you don't log them twice
• Or log workouts with sets, distance and time, and nights with how rested you felt

SEE HOW IT ADDS UP
• Trends: week, month and year views. Tap any bar for what's behind it
• Last 7 days: one minute to look back, and one thing to aim for next

PRIVATE BY DEFAULT
• No ads, no third-party analytics, and your data is never sold
• Lock Orpit with your fingerprint or phone PIN
• Export everything, or delete your account at any time

In English and Arabic, with a full right-to-left layout.
```

**Release notes** for the first build (500 max)

```
The first release: habits, workouts, sleep and money in one app, with spending tracked from your bank messages. In English and Arabic.
```

---

## Arabic (ar)

**App name**

```
Orpit: تتبّع يومك
```

**Short description**

```
العادات والمهام والنوم والمال، وإنفاقك يُتتبَّع من رسائل البنك.
```

**Full description**

```
يعرض Orpit ما يحتاجه يومك ويتيح لك تسجيله بلمسة واحدة: عاداتك ومهامك وتمارينك ونومك وأموالك في مكان واحد.

فعّل رسائل البنك ويتتبّع Orpit إنفاقك بدلًا منك. كل دفعة بالبطاقة وكل تحويل وكل إشعار براتبك من بنكك أو محفظتك يتحول إلى معاملة في الحساب الصحيح، مع الرصيد الذي أبلغ عنه البنك. تُقرأ الرسائل على هاتفك، ولا يغادره نصها أبدًا.

المال
• الإنفاق من رسائل البنوك والمحافظ، أو تضيفه بنفسك في لمسات قليلة
• المتاح للإنفاق: ما تبقى هذا الشهر بعد الفواتير القادمة، وكم يعني ذلك في اليوم
• ميزانيات تنبّهك قبل أن تتجاوزها، لا بعدها
• اشتراكات وفواتير تُكتشف من مدفوعاتك، مع تذكير قبل كل واحدة
• أهداف مرتبطة بحساب حقيقي، وصافي ثروتك عبر كل حساباتك
• عملات متعددة تُحوَّل بسعر اليوم

اليوم
• العادات المستحقة، ثم المهام المتأخرة والمستحقة، ثم المتاح للإنفاق ونوم الليلة الماضية، في شاشة واحدة
• أنجز عادة أو مهمة بلمسة واحدة، وشاهد يومك بنظرة على أداة في الشاشة الرئيسية

العادات
• أهداف أسبوعية: الأسبوع يُحسب عند 70%، فلا يكسر يوم بطيء سلسلتك
• خطط متى وأين تؤدي كل عادة

المهام
• قوائم للدراسة أو العمل أو أي شيء آخر، مع مواعيد وملاحظات

التمارين والنوم
• الخطوات والنوم والتمارين تُقرأ من Health Connect، فلا تسجّلها مرتين
• أو سجّل تمارينك بالمجموعات والمسافة والوقت، ونومك ومدى شعورك بالراحة

شاهد كيف يتراكم كل شيء
• الاتجاهات: عرض أسبوعي وشهري وسنوي، والمس أي عمود لترى ما وراءه
• آخر 7 أيام: دقيقة لتنظر إلى ما مضى، وهدف واحد للأسبوع القادم

خاص من البداية
• بلا إعلانات، وبلا أدوات تحليل لأطراف ثالثة، ولا تُباع بياناتك أبدًا
• اقفل Orpit ببصمتك أو رمز هاتفك
• صدّر كل بياناتك، أو احذف حسابك في أي وقت

بالعربية والإنجليزية، مع واجهة كاملة من اليمين إلى اليسار.
```

**Release notes**

```
الإصدار الأول: العادات والتمارين والنوم والمال في تطبيق واحد، مع تتبّع إنفاقك من رسائل البنك. بالعربية والإنجليزية.
```

---

## Store settings

| Field | Value |
| --- | --- |
| App or game | App |
| Category | Productivity (Finance also fits; Productivity is the closer match for habits + money together) |
| Tags | Habit tracker, Budgeting, Personal finance, Sleep tracking, Workout tracking (pick what Play offers) |
| Contact email | youssif_mohammed@aucegypt.edu |
| Website | https://orpitapp.com |
| Privacy policy | https://orpitapp.com/privacy (asked for under App content) |
| Account deletion | https://orpitapp.com/delete-account (asked for in the Data safety form) |
| Support page | https://orpitapp.com/support (Play has no field for it; it answers the common questions) |

The names of banks and wallets are left out on purpose: Play treats other
companies' names in a listing as a trademark question, and "bank and wallet
messages" says the same thing without raising it.
