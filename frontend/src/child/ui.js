// Button and label text that is NOT Nova speaking (Nova's own lines always come from the approved phrase pack).
// Hebrew and Arabic texts are a first draft: have a native speaker check them before real use.
const T = {
  en: { listening: 'Nova is listening', sayOrTap: 'Say a word, or tap a picture', tapOnly: 'Tap a picture', help: 'Help', break: 'Break', stop: 'Stop',
    plan: 'Dad and Lina made today’s plan', changed: 'What changed?', missions: 'My missions', stepOf: (i, n) => `Step ${i} of ${n}`, sent: 'Sent ✓',
    back: 'Back to my day', feelings: 'How do I feel?', garden: 'My garden', gardenEmpty: 'Your garden is waiting for its first flower.', newFlower: 'A new flower grew!', settings: 'My settings',
    grownup: 'Grown-ups only', enterCode: 'Enter the grown-up code', wrong: 'Try again', ok: 'OK', cancel: 'Cancel', exit: 'Exit Child Mode',
    gate: { choose: 'Choose a grown-up code (4 to 8 digits)', repeat: 'Type the code again', differ: 'The codes did not match. Try again', tooEasy: 'Choose a code a child cannot guess (not 1234 or 1111)', offline: 'No connection: the code cannot be checked right now', unavailable: 'The code cannot be checked right now', locked: (time) => `Locked after 5 wrong tries. Try again at ${time}` },
    showText: 'Show Nova’s words as text', speak: 'Nova speaks out loud', mic: 'Listen for my voice (tapping always works)', slowTalk: 'Nova talks slowly',
    novaOn: 'Show Nova', motion: 'Movement', off: 'Off', low: 'Low', normal: 'Normal', language: 'Language', loading: 'Loading…', planB: 'Easier idea from Dad', mission: 'Mission',
    tags: { solo: 'I did it by myself!', asked_help: 'I asked for help', with_parent: 'We did it together', break_return: 'I took a break and came back' },
    feel: { good: 'Good', tired: 'Tired', too_loud: 'Too loud', need_space: 'I need space' } },
  he: { listening: 'נובה מקשיבה', sayOrTap: 'אפשר להגיד מילה או ללחוץ על תמונה', tapOnly: 'לוחצים על תמונה', help: 'עזרה', break: 'הפסקה', stop: 'עצור',
    plan: 'אבא ולינה הכינו את התוכנית להיום', changed: 'מה השתנה?', missions: 'המשימות שלי', stepOf: (i, n) => `שלב ${i} מתוך ${n}`, sent: 'נשלח ✓',
    back: 'חזרה ליום שלי', feelings: 'איך אני מרגישה?', garden: 'הגינה שלי', gardenEmpty: 'הגינה מחכה לפרח הראשון.', newFlower: 'פרח חדש צמח!', settings: 'ההגדרות שלי',
    grownup: 'למבוגרים בלבד', enterCode: 'מקלידים את קוד המבוגר', wrong: 'נסו שוב', ok: 'אישור', cancel: 'ביטול', exit: 'יציאה ממצב ילד',
    gate: { choose: 'בוחרים קוד מבוגר (4 עד 8 ספרות)', repeat: 'מקלידים את הקוד שוב', differ: 'הקודים לא תאמו. נסו שוב', tooEasy: 'בחרו קוד שקשה לילד לנחש (לא 1234 או 1111)', offline: 'אין חיבור: אי אפשר לבדוק את הקוד כרגע', unavailable: 'אי אפשר לבדוק את הקוד כרגע', locked: (time) => `נעול אחרי 5 ניסיונות שגויים. אפשר לנסות שוב ב-${time}` },
    showText: 'להציג את דברי נובה כטקסט', speak: 'נובה מדברת בקול', mic: 'להקשיב לקול שלי (לחיצה תמיד עובדת)', slowTalk: 'נובה מדברת לאט',
    novaOn: 'להציג את נובה', motion: 'תנועה', off: 'כבוי', low: 'מעט', normal: 'רגיל', language: 'שפה', loading: 'טוען…', planB: 'רעיון קל יותר מאבא', mission: 'משימה',
    tags: { solo: 'עשיתי את זה לבד!', asked_help: 'ביקשתי עזרה', with_parent: 'עשינו את זה ביחד', break_return: 'לקחתי הפסקה וחזרתי' },
    feel: { good: 'טוב', tired: 'עייפה', too_loud: 'חזק מדי', need_space: 'אני צריכה מרחב' } },
  ar: { listening: 'نوفا تستمع', sayOrTap: 'قولي كلمة أو اضغطي على صورة', tapOnly: 'اضغطي على صورة', help: 'مساعدة', break: 'استراحة', stop: 'توقف',
    plan: 'أبي ولينا أعدّا خطة اليوم', changed: 'ما الذي تغيّر؟', missions: 'مهامي', stepOf: (i, n) => `الخطوة ${i} من ${n}`, sent: 'تم الإرسال ✓',
    back: 'العودة إلى يومي', feelings: 'كيف أشعر؟', garden: 'حديقتي', gardenEmpty: 'حديقتك تنتظر أول زهرة.', newFlower: 'نمت زهرة جديدة!', settings: 'إعداداتي',
    grownup: 'للكبار فقط', enterCode: 'أدخلي رمز الكبار', wrong: 'حاولي مرة أخرى', ok: 'موافق', cancel: 'إلغاء', exit: 'الخروج من وضع الطفل',
    gate: { choose: 'اختاروا رمز الكبار (من 4 إلى 8 أرقام)', repeat: 'أدخلوا الرمز مرة أخرى', differ: 'الرمزان غير متطابقين. حاولوا مرة أخرى', tooEasy: 'اختاروا رمزاً يصعب على الطفل تخمينه (ليس 1234 أو 1111)', offline: 'لا يوجد اتصال: لا يمكن التحقق من الرمز الآن', unavailable: 'لا يمكن التحقق من الرمز الآن', locked: (time) => `مقفل بعد 5 محاولات خاطئة. حاولوا مرة أخرى عند ${time}` },
    showText: 'إظهار كلام نوفا كنص', speak: 'نوفا تتكلم بصوت عالٍ', mic: 'الاستماع إلى صوتي (الضغط يعمل دائماً)', slowTalk: 'نوفا تتكلم ببطء',
    novaOn: 'إظهار نوفا', motion: 'الحركة', off: 'إيقاف', low: 'قليلة', normal: 'عادية', language: 'اللغة', loading: 'جارٍ التحميل…', planB: 'فكرة أسهل من أبي', mission: 'مهمة',
    tags: { solo: 'فعلتها بنفسي!', asked_help: 'طلبت المساعدة', with_parent: 'فعلناها معاً', break_return: 'أخذت استراحة وعدت' },
    feel: { good: 'بخير', tired: 'متعبة', too_loud: 'صوت عالٍ', need_space: 'أحتاج مساحة' } },
};
export const t = (lang) => T[lang] || T.en;
export const isRtl = (lang) => lang === 'he' || lang === 'ar';
