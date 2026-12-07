import {
  Building2, CheckCircle2, ClipboardCheck, FileSpreadsheet, FileWarning, FolderKanban, Gauge, Hammer, ListOrdered,
  PenLine, PlayCircle, ScrollText, Settings2, ShieldAlert, ShieldCheck, UserPlus, Users, Wallet,
} from "lucide-react";

export const ROLE_SCOPE_COPY = {
  MP_OFFICE: "You can recommend works for your constituency and follow what happens to them.",
  DISTRICT_AUTHORITY: "You review, sanction and monitor works in your district.",
  IMPLEMENTING_AGENCY: "You see only the works assigned to your agency and report their progress.",
  DISTRICT_AUDITOR: "You review risk signals across the districts assigned to you.",
  PLATFORM_ADMIN: "You manage who can sign in and the scoring settings. You do not see project financials.",
};

export const ROLE_SCOPE_COPY_HI = {
  MP_OFFICE: "आप अपने निर्वाचन क्षेत्र के लिए कार्यों की अनुशंसा कर सकते हैं और उनकी प्रगति देख सकते हैं।",
  DISTRICT_AUTHORITY: "आप अपने ज़िले के कार्यों की समीक्षा, स्वीकृति और निगरानी करते हैं।",
  IMPLEMENTING_AGENCY: "आपको केवल अपनी एजेंसी को सौंपे गए कार्य दिखते हैं और आप उनकी प्रगति दर्ज करते हैं।",
  DISTRICT_AUDITOR: "आप अपने निर्धारित ज़िलों में जोखिम संकेतों की समीक्षा करते हैं।",
  PLATFORM_ADMIN: "आप उपयोगकर्ता पहुँच और स्कोरिंग सेटिंग प्रबंधित करते हैं। आप परियोजना वित्त नहीं देखते।",
};

// src.kind: "summary" -> pick(/dashboard/summary data, shared via SWR cache with TopbarWidgets);
// "users" -> pick(/admin/users rows); "config" -> active scoring config version.
const statusSummary = (status) => ({ kind: "summary", pick: (d) => d.projects_by_status?.[status] ?? null });
const bandSummary = (band) => ({
  kind: "summary",
  pick: (d) => (d.risk_bands && Object.keys(d.risk_bands).length ? (d.risk_bands[band] || 0) : null),
});
const thinSummary = {
  kind: "summary",
  pick: (d) => (d.risk_bands && Object.keys(d.risk_bands).length ? (d.risk_bands.INSUFFICIENT_DATA || 0) + (d.risk_bands.NOT_ASSESSED || 0) : null),
};
const pendingUsersSrc = { kind: "users", pick: (rows) => rows.filter((u) => !u.role && u.is_active !== false).length };
const activeAdminsSrc = { kind: "users", pick: (rows) => rows.filter((u) => u.role === "PLATFORM_ADMIN" && u.is_active !== false).length };
const verifySrc = { kind: "summary", pick: (d) => (typeof d.progress_verification?.pending === "number" ? d.progress_verification.pending : null) };
const plural = (n, one, many) => (n === 1 ? one : many);

export const ATTENTION = {
  DISTRICT_AUDITOR: [
    { key: "crit", icon: ShieldAlert, tone: "error", src: bandSummary("CRITICAL"),
      text: (n) => `${plural(n, "project has", "projects have")} a critical risk signal that requires verification`, link: "/risk-queue?band=CRITICAL", cta: "Open critical items" },
    { key: "high", icon: FileWarning, tone: "warn", src: bandSummary("HIGH"),
      text: (n) => `${plural(n, "project has", "projects have")} a high risk signal waiting for review`, link: "/risk-queue?band=HIGH", cta: "Open high-risk items" },
    { key: "thin", icon: Gauge, tone: "info", src: thinSummary,
      text: (n) => `${plural(n, "project has", "projects have")} too little data to assess (unavailable, not low risk)`, link: "/risk-queue?band=NOT_ASSESSED", cta: "See data gaps" },
  ],
  DISTRICT_AUTHORITY: [
    { key: "pverify", icon: ClipboardCheck, tone: "warn", src: verifySrc, text: (n) => `${plural(n, "progress update is", "progress updates are")} awaiting your verification`, link: "/verification", cta: "Open verification queue",
      tx: { text: (n) => (n === 1 ? ["verify.home.one", "progress update is awaiting your verification"] : ["verify.home.many", "progress updates are awaiting your verification"]), cta: ["verify.home.cta", "Open verification queue"] } },
    { key: "rec", icon: ClipboardCheck, tone: "warn", src: statusSummary("RECOMMENDED"), text: (n) => `${plural(n, "work is", "works are")} waiting for a feasibility review`, link: "/projects?project_status=RECOMMENDED", cta: "Review recommended works" },
    { key: "feas", icon: ShieldCheck, tone: "warn", src: statusSummary("UNDER_FEASIBILITY_REVIEW"), text: (n) => `${plural(n, "work is", "works are")} waiting for a sanction decision`, link: "/projects?project_status=UNDER_FEASIBILITY_REVIEW", cta: "Decide on sanction" },
    { key: "sanc", icon: Building2, tone: "info", src: statusSummary("SANCTIONED"), text: (n) => `sanctioned ${plural(n, "work has", "works have")} no implementing agency yet`, link: "/projects?project_status=SANCTIONED", cta: "Assign an agency" },
    { key: "verif", icon: CheckCircle2, tone: "info", src: statusSummary("UNDER_VERIFICATION"), text: (n) => `${plural(n, "work is", "works are")} under verification after completion was reported`, link: "/projects?project_status=UNDER_VERIFICATION", cta: "Open verification" },
  ],
  IMPLEMENTING_AGENCY: [
    { key: "start", icon: PlayCircle, tone: "info", src: statusSummary("AGENCY_ASSIGNED"), text: (n) => `assigned ${plural(n, "work is", "works are")} waiting to be started`, link: "/projects?project_status=AGENCY_ASSIGNED", cta: "Open assigned works" },
    { key: "prog", icon: Hammer, tone: "warn", src: statusSummary("IN_PROGRESS"), text: (n) => `${plural(n, "work is", "works are")} in progress. Keep progress updates current`, link: "/projects?project_status=IN_PROGRESS", cta: "Update progress" },
    { key: "ver", icon: ClipboardCheck, tone: "info", src: statusSummary("UNDER_VERIFICATION"), text: (n) => `completed ${plural(n, "work is", "works are")} not yet verified`, link: "/projects?project_status=UNDER_VERIFICATION", cta: "Check status" },
  ],
  MP_OFFICE: [
    { key: "rec", icon: ClipboardCheck, tone: "info", src: statusSummary("RECOMMENDED"), text: (n) => `recommended ${plural(n, "work is", "works are")} waiting for district review`, link: "/projects?project_status=RECOMMENDED", cta: "View recommended works" },
    { key: "sanc", icon: ShieldCheck, tone: "ok", src: statusSummary("SANCTIONED"), text: (n) => `${plural(n, "work has", "works have")} been sanctioned`, link: "/projects?project_status=SANCTIONED", cta: "View sanctioned works" },
    { key: "prog", icon: Hammer, tone: "info", src: statusSummary("IN_PROGRESS"), text: (n) => `${plural(n, "work is", "works are")} in progress`, link: "/projects?project_status=IN_PROGRESS", cta: "Follow progress" },
  ],
  PLATFORM_ADMIN: [
    { key: "new", icon: UserPlus, tone: "warn", src: pendingUsersSrc,
      text: (n) => `${plural(n, "person has", "people have")} signed in but ${plural(n, "has", "have")} no role yet`, link: "/admin/users", cta: "Grant access" },
    { key: "adm", icon: Users, tone: "ok", src: activeAdminsSrc,
      text: (n) => `active Platform ${plural(n, "Administrator", "Administrators")} (at least one must always remain)`, link: "/admin/users", cta: "Review administrators", alertAtZero: true },
    { key: "cfg", icon: Settings2, tone: "info", src: { kind: "config" }, link: "/admin/users", cta: "Open users and access" },
  ],
};

export const ATTENTION_HI = {
  DISTRICT_AUDITOR: [
    { key: "crit", icon: ShieldAlert, tone: "error", src: bandSummary("CRITICAL"),
      text: (n) => `${plural(n, "परियोजना में", "परियोजनाओं में")} अति-गंभीर जोखिम संकेत है जिसके सत्यापन की आवश्यकता है`, link: "/risk-queue?band=CRITICAL", cta: "अति-गंभीर मामले खोलें" },
    { key: "high", icon: FileWarning, tone: "warn", src: bandSummary("HIGH"),
      text: (n) => `${plural(n, "परियोजना में", "परियोजनाओं में")} उच्च जोखिम संकेत समीक्षा की प्रतीक्षा में है`, link: "/risk-queue?band=HIGH", cta: "उच्च-जोखिम मामले खोलें" },
    { key: "thin", icon: Gauge, tone: "info", src: thinSummary,
      text: (n) => `${plural(n, "परियोजना में", "परियोजनाओं में")} मूल्यांकन के लिए पर्याप्त डेटा नहीं है (अनुपलब्ध, कम जोखिम नहीं)`, link: "/risk-queue?band=NOT_ASSESSED", cta: "डेटा अंतराल देखें" },
  ],
  DISTRICT_AUTHORITY: [
    { key: "pverify", icon: ClipboardCheck, tone: "warn", src: verifySrc, text: (n) => `${plural(n, "progress update is", "progress updates are")} awaiting your verification`, link: "/verification", cta: "Open verification queue",
      tx: { text: (n) => (n === 1 ? ["verify.home.one", "progress update is awaiting your verification"] : ["verify.home.many", "progress updates are awaiting your verification"]), cta: ["verify.home.cta", "Open verification queue"] } },
    { key: "rec", icon: ClipboardCheck, tone: "warn", src: statusSummary("RECOMMENDED"), text: (n) => `${plural(n, "कार्य", "कार्य")} व्यवहार्यता समीक्षा की प्रतीक्षा में ${plural(n, "है", "हैं")}`, link: "/projects?project_status=RECOMMENDED", cta: "अनुशंसित कार्य देखें" },
    { key: "feas", icon: ShieldCheck, tone: "warn", src: statusSummary("UNDER_FEASIBILITY_REVIEW"), text: (n) => `${plural(n, "कार्य", "कार्य")} स्वीकृति निर्णय की प्रतीक्षा में ${plural(n, "है", "हैं")}`, link: "/projects?project_status=UNDER_FEASIBILITY_REVIEW", cta: "स्वीकृति पर निर्णय लें" },
    { key: "sanc", icon: Building2, tone: "info", src: statusSummary("SANCTIONED"), text: (n) => `स्वीकृत ${plural(n, "कार्य में", "कार्यों में")} अभी कार्यदायी एजेंसी नियुक्त नहीं है`, link: "/projects?project_status=SANCTIONED", cta: "एजेंसी नियुक्त करें" },
    { key: "verif", icon: CheckCircle2, tone: "info", src: statusSummary("UNDER_VERIFICATION"), text: (n) => `पूर्णता सूचना के बाद ${plural(n, "कार्य", "कार्य")} सत्यापन के अधीन ${plural(n, "है", "हैं")}`, link: "/projects?project_status=UNDER_VERIFICATION", cta: "सत्यापन खोलें" },
  ],
  IMPLEMENTING_AGENCY: [
    { key: "start", icon: PlayCircle, tone: "info", src: statusSummary("AGENCY_ASSIGNED"), text: (n) => `सौंपा गया ${plural(n, "कार्य", "कार्य")} शुरू होने की प्रतीक्षा में ${plural(n, "है", "हैं")}`, link: "/projects?project_status=AGENCY_ASSIGNED", cta: "सौंपे गए कार्य खोलें" },
    { key: "prog", icon: Hammer, tone: "warn", src: statusSummary("IN_PROGRESS"), text: (n) => `${plural(n, "कार्य", "कार्य")} प्रगति पर ${plural(n, "है", "हैं")}। प्रगति अद्यतन रखें`, link: "/projects?project_status=IN_PROGRESS", cta: "प्रगति अपडेट करें" },
    { key: "ver", icon: ClipboardCheck, tone: "info", src: statusSummary("UNDER_VERIFICATION"), text: (n) => `पूर्ण ${plural(n, "कार्य", "कार्य")} अभी सत्यापित नहीं ${plural(n, "हुआ है", "हुए हैं")}`, link: "/projects?project_status=UNDER_VERIFICATION", cta: "स्थिति जाँचें" },
  ],
  MP_OFFICE: [
    { key: "rec", icon: ClipboardCheck, tone: "info", src: statusSummary("RECOMMENDED"), text: (n) => `अनुशंसित ${plural(n, "कार्य", "कार्य")} ज़िला समीक्षा की प्रतीक्षा में ${plural(n, "है", "हैं")}`, link: "/projects?project_status=RECOMMENDED", cta: "अनुशंसित कार्य देखें" },
    { key: "sanc", icon: ShieldCheck, tone: "ok", src: statusSummary("SANCTIONED"), text: (n) => `${plural(n, "कार्य", "कार्य")} स्वीकृत ${plural(n, "हो चुका है", "हो चुके हैं")}`, link: "/projects?project_status=SANCTIONED", cta: "स्वीकृत कार्य देखें" },
    { key: "prog", icon: Hammer, tone: "info", src: statusSummary("IN_PROGRESS"), text: (n) => `${plural(n, "कार्य", "कार्य")} प्रगति पर ${plural(n, "है", "हैं")}`, link: "/projects?project_status=IN_PROGRESS", cta: "प्रगति देखें" },
  ],
  PLATFORM_ADMIN: [
    { key: "new", icon: UserPlus, tone: "warn", src: pendingUsersSrc,
      text: (n) => `${plural(n, "व्यक्ति ने", "लोगों ने")} साइन इन किया है पर अभी कोई भूमिका नहीं मिली है`, link: "/admin/users", cta: "पहुँच प्रदान करें" },
    { key: "adm", icon: Users, tone: "ok", src: activeAdminsSrc,
      text: (n) => `सक्रिय प्लेटफ़ॉर्म प्रशासक (कम से कम एक हमेशा रहना चाहिए)`, link: "/admin/users", cta: "प्रशासक देखें", alertAtZero: true },
    { key: "cfg", icon: Settings2, tone: "info", src: { kind: "config" }, link: "/admin/users", cta: "उपयोगकर्ता और पहुँच खोलें" },
  ],
};

export const TASKS = [
  { id: "verify", perm: ["project.verify_progress"], icon: ClipboardCheck, title: "Verify reported progress", does: "Review progress that agencies reported and confirm, correct or reject it.", steps: "About 2 steps", to: "/verification",
    tx: { title: ["verify.task.title", "Verify reported progress"], does: ["verify.task.does", "Review progress that agencies reported and confirm, correct or reject it."], steps: ["verify.task.steps", "About 2 steps"] } },
  { id: "queue", perm: ["risk.view"], icon: ListOrdered, title: "Review risk queue", does: "Work through risk signals, highest first, and note what you verified.", steps: "About 3 steps", to: "/risk-queue" },
  { id: "projects", perm: ["project.view"], icon: FolderKanban, title: "Browse projects", does: "Search and filter works in your scope and open any record.", steps: "1 step", to: "/projects" },
  { id: "upload", perm: ["ingestion.upload"], icon: FileSpreadsheet, title: "Upload a workbook", does: "Preview a project workbook, check the differences, then confirm the import.", steps: "About 4 steps", to: "/ingestion" },
  { id: "run", perm: ["risk.run"], icon: Gauge, title: "Run risk analysis", does: "Score projects against benchmarks to produce new risk signals.", steps: "About 2 steps", to: "/risk-queue" },
  { id: "recommend", perm: ["project.create_recommendation"], icon: PenLine, title: "Recommend a work", does: "Propose a new work for your constituency. The district reviews it next.", steps: "About 3 steps", to: "/projects" },
  { id: "payment", perm: ["project.record_payment"], icon: Wallet, title: "Record a payment", does: "Payments are recorded on a project. Open it in the register, then choose Record payment.", steps: "About 2 steps", to: "/projects" },
  { id: "users", perm: ["users.manage"], icon: Users, title: "Manage users", does: "Give people a role and scope, or turn access off.", steps: "About 2 steps", to: "/admin/users" },
  { id: "audit", perm: ["audit.view"], icon: ScrollText, title: "Check audit trail", does: "See who did what and when, in tamper-evident records.", steps: "1 step", to: "/audit" },
];

export const TASKS_HI = [
  { id: "verify", perm: ["project.verify_progress"], icon: ClipboardCheck, title: "Verify reported progress", does: "Review progress that agencies reported and confirm, correct or reject it.", steps: "About 2 steps", to: "/verification",
    tx: { title: ["verify.task.title", "Verify reported progress"], does: ["verify.task.does", "Review progress that agencies reported and confirm, correct or reject it."], steps: ["verify.task.steps", "About 2 steps"] } },
  { id: "queue", perm: ["risk.view"], icon: ListOrdered, title: "जोखिम कतार की समीक्षा करें", does: "सबसे उच्च प्राथमिकता वाले जोखिम संकेतों को क्रम से जाँचें और सत्यापन दर्ज करें।", steps: "लगभग 3 चरण", to: "/risk-queue" },
  { id: "projects", perm: ["project.view"], icon: FolderKanban, title: "परियोजनाएँ देखें", does: "अपने दायरे के कार्य खोजें, फ़िल्टर करें और कोई भी रिकॉर्ड खोलें।", steps: "1 चरण", to: "/projects" },
  { id: "upload", perm: ["ingestion.upload"], icon: FileSpreadsheet, title: "कार्यपुस्तिका अपलोड करें", does: "परियोजना कार्यपुस्तिका का पूर्वावलोकन देखें, अंतर जाँचें और आयात की पुष्टि करें।", steps: "लगभग 4 चरण", to: "/ingestion" },
  { id: "run", perm: ["risk.run"], icon: Gauge, title: "जोखिम विश्लेषण चलाएँ", does: "नए जोखिम संकेत बनाने के लिए बेंचमार्क के विरुद्ध परियोजनाओं को स्कोर करें।", steps: "लगभग 2 चरण", to: "/risk-queue" },
  { id: "recommend", perm: ["project.create_recommendation"], icon: PenLine, title: "कार्य की अनुशंसा करें", does: "अपने निर्वाचन क्षेत्र के लिए नया कार्य प्रस्तावित करें। इसके बाद ज़िला समीक्षा करता है।", steps: "लगभग 3 चरण", to: "/projects" },
  { id: "payment", perm: ["project.record_payment"], icon: Wallet, title: "भुगतान दर्ज करें", does: "भुगतान परियोजना के भीतर दर्ज होते हैं। रजिस्टर में कार्य खोलें और 'भुगतान दर्ज करें' चुनें।", steps: "लगभग 2 चरण", to: "/projects" },
  { id: "users", perm: ["users.manage"], icon: Users, title: "उपयोगकर्ता प्रबंधित करें", does: "लोगों को भूमिका और दायरा दें, या पहुँच बंद करें।", steps: "लगभग 2 चरण", to: "/admin/users" },
  { id: "audit", perm: ["audit.view"], icon: ScrollText, title: "ऑडिट ट्रेल जाँचें", does: "देखें किसने कब क्या किया — छेड़छाड़-रोधी रिकॉर्ड में।", steps: "1 चरण", to: "/audit" },
];

export const LOOP = [
  { label: "Ingest", desc: "Project workbooks are uploaded and previewed." },
  { label: "Validate", desc: "Errors and gaps are flagged before anything is saved." },
  { label: "Score", desc: "Detectors compare cost, payments, scope and contractors." },
  { label: "Review", desc: "People check each risk signal against evidence." },
  { label: "Decide", desc: "Authorities sanction, hold or act on verified findings." },
  { label: "Audit", desc: "Every action is recorded in the audit trail." },
];

export const LOOP_HI = [
  { label: "आयात", desc: "परियोजना कार्यपुस्तिकाएँ अपलोड और पूर्वावलोकित की जाती हैं।" },
  { label: "सत्यापन", desc: "कुछ भी सहेजने से पहले त्रुटियाँ और अंतराल चिह्नित किए जाते हैं।" },
  { label: "स्कोरिंग", desc: "डिटेक्टर लागत, भुगतान, कार्यक्षेत्र और ठेकेदारों की तुलना करते हैं।" },
  { label: "समीक्षा", desc: "लोग प्रत्येक जोखिम संकेत को साक्ष्यों के साथ जाँचते हैं।" },
  { label: "निर्णय", desc: "अधिकारी सत्यापित निष्कर्षों पर स्वीकृति, रोक या कार्रवाई करते हैं।" },
  { label: "ऑडिट", desc: "हर क्रिया ऑडिट ट्रेल में दर्ज की जाती है।" },
];

export const ROLE_STEPS = {
  MP_OFFICE: { steps: [4], note: "You start the loop by recommending works; districts decide on them." },
  DISTRICT_AUTHORITY: { steps: [0, 1, 4], note: "You bring data in and make the sanction and status decisions." },
  IMPLEMENTING_AGENCY: { steps: [4], note: "Your progress updates feed the checks that follow." },
  DISTRICT_AUDITOR: { steps: [2, 3], note: "You run scoring and review each signal before anything is concluded." },
  PLATFORM_ADMIN: { steps: [5], note: "You keep access and settings safe; every change lands in the audit trail." },
};

export const ROLE_STEPS_HI = {
  MP_OFFICE: { steps: [4], note: "आप कार्यों की अनुशंसा करके प्रक्रिया शुरू करते हैं; ज़िले निर्णय लेते हैं।" },
  DISTRICT_AUTHORITY: { steps: [0, 1, 4], note: "आप डेटा आयात करते हैं और स्वीकृति व स्थिति निर्णय लेते हैं।" },
  IMPLEMENTING_AGENCY: { steps: [4], note: "आपके प्रगति अपडेट आगे की जाँचों को आधार देते हैं।" },
  DISTRICT_AUDITOR: { steps: [2, 3], note: "आप स्कोरिंग चलाते हैं और किसी निष्कर्ष से पहले हर संकेत की समीक्षा करते हैं।" },
  PLATFORM_ADMIN: { steps: [5], note: "आप पहुँच और सेटिंग सुरक्षित रखते हैं; हर बदलाव ऑडिट ट्रेल में दर्ज होता है।" },
};

export const CHECKLISTS = {
  MP_OFFICE: ["Read how scores work and what a risk signal means", "Recommend your first work", "Check the status of a recommended work"],
  DISTRICT_AUTHORITY: ["Open the project register and find a recommended work", "Complete a feasibility review", "Assign an implementing agency to a sanctioned work", "Look at the audit trail for your district"],
  IMPLEMENTING_AGENCY: ["Open one of your assigned works", "Post a progress update with a verifiable date", "Upload a supporting document if one is missing"],
  DISTRICT_AUDITOR: ["Open the risk queue and read one critical item", "Check which detectors fired and why", "Note any item with too little data instead of treating it as low risk", "Open the audit trail"],
  PLATFORM_ADMIN: ["Give a new user a role and scope", "Confirm at least one other active administrator exists", "Review the active scoring configuration"],
};

export const CHECKLISTS_HI = {
  MP_OFFICE: ["पढ़ें कि स्कोर कैसे काम करते हैं और जोखिम संकेत का क्या अर्थ है", "अपना पहला कार्य अनुशंसित करें", "अनुशंसित कार्य की स्थिति जाँचें"],
  DISTRICT_AUTHORITY: ["परियोजना रजिस्टर खोलें और अनुशंसित कार्य खोजें", "व्यवहार्यता समीक्षा पूरी करें", "स्वीकृत कार्य को कार्यदायी एजेंसी सौंपें", "अपने ज़िले का ऑडिट ट्रेल देखें"],
  IMPLEMENTING_AGENCY: ["अपना कोई एक सौंपा गया कार्य खोलें", "सत्यापनीय तिथि के साथ प्रगति अपडेट दर्ज करें", "कोई दस्तावेज़ अनुपस्थित हो तो सहायक दस्तावेज़ अपलोड करें"],
  DISTRICT_AUDITOR: ["जोखिम कतार खोलें और एक अति-गंभीर मामला पढ़ें", "जाँचें कि कौन-से डिटेक्टर सक्रिय हुए और क्यों", "कम डेटा वाले मामले को कम जोखिम मानने के बजाय डेटा अंतराल दर्ज करें", "ऑडिट ट्रेल खोलें"],
  PLATFORM_ADMIN: ["नए उपयोगकर्ता को भूमिका और दायरा दें", "पुष्टि करें कि कम से कम एक अन्य सक्रिय प्रशासक मौजूद है", "सक्रिय स्कोरिंग कॉन्फ़िगरेशन की समीक्षा करें"],
};

export function getHomeConfig(lang) {
  const hi = lang === "hi";
  return {
    roleScopeCopy: hi ? ROLE_SCOPE_COPY_HI : ROLE_SCOPE_COPY,
    attention: hi ? ATTENTION_HI : ATTENTION,
    tasks: hi ? TASKS_HI : TASKS,
    loop: hi ? LOOP_HI : LOOP,
    roleSteps: hi ? ROLE_STEPS_HI : ROLE_STEPS,
    checklists: hi ? CHECKLISTS_HI : CHECKLISTS,
  };
}
