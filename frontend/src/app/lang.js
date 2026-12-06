// Tiny language store for the shell chrome only (EN | हिन्दी). Pages are translated by their own owners later.
import { useCallback, useSyncExternalStore } from "react";

const KEY = "mplads.lang";
const SUPPORTED = ["en", "hi"];

const DICT = {
  en: {
    skip: "Skip to main content", home: "Home", dashboard: "Dashboard", projects: "Project register", ingestion: "Data ingestion",
    riskQueue: "Risk review queue", investigations: "Investigations", evidence: "Evidence", audit: "Audit trail", users: "Users & access",
    map: "District map", administration: "Administration", help: "Help & guardrails", overview: "Overview", work: "Work", intelligence: "Intelligence", administration: "Administration",
    decisionOnly: "Decision support only", decisionNote: "A risk signal is a prompt for human verification, never a finding.",
    brandSub: "Audit-triage workspace", primary: "Primary", openNav: "Open navigation", closeNav: "Close navigation",
    collapse: "Collapse sidebar", expand: "Expand sidebar", search: "Search", searchPlaceholder: "Search pages or projects by title or source ID",
    searchHint: "Type 2 or more characters to search projects", noResults: "No matches", pages: "Pages", projectsGroup: "Projects", searching: "Searching",
    notifications: "Notifications", noNotifications: "You are all caught up", noNotificationsText: "Nothing needs attention right now.",
    needsAttention: "Needs attention", account: "Account settings", shortcuts: "Keyboard shortcuts", roles: "Roles & access", signOut: "Sign out",
    language: "Language", scope: "Scope", allScope: "All districts (administration)", noScope: "No scope assigned", profile: "Account menu",
    close: "Close", previewTitle: "Account settings (preview)",
    previewText: "This is a UI preview with mock data and no sign-in. In the real workspace this opens your account profile, where you manage your name, email and security.",
    previewSignOut: "Preview mode: there is no session to sign out of.", breadcrumbHome: "Home",
    footerNote: "Decision support only. Synthetic demonstration data, not connected to any government system.",
    footerGuard: "A risk signal is not a fraud verdict. Missing data means low coverage, not low risk.",
    rights: "All rights reserved.", footerNav: "Footer", navigated: "Navigated to",
  },
  hi: {
    skip: "मुख्य सामग्री पर जाएँ", home: "होम", dashboard: "डैशबोर्ड", projects: "परियोजना रजिस्टर", ingestion: "डेटा आयात",
    riskQueue: "जोखिम समीक्षा कतार", investigations: "जाँच", evidence: "साक्ष्य", audit: "ऑडिट ट्रेल", users: "उपयोगकर्ता और पहुँच",
    map: "ज़िला मानचित्र", help: "सहायता और सुरक्षा-सीमाएँ", overview: "अवलोकन", work: "कार्य", intelligence: "विश्लेषण", administration: "प्रशासन",
    decisionOnly: "केवल निर्णय सहायता", decisionNote: "जोखिम संकेत मानवीय सत्यापन का संकेत है, कोई निष्कर्ष नहीं।",
    brandSub: "ऑडिट-ट्रायेज कार्यक्षेत्र", primary: "मुख्य", openNav: "नेविगेशन खोलें", closeNav: "नेविगेशन बंद करें",
    collapse: "साइडबार छोटा करें", expand: "साइडबार बड़ा करें", search: "खोजें", searchPlaceholder: "शीर्षक या स्रोत आईडी से पृष्ठ या परियोजना खोजें",
    searchHint: "परियोजना खोजने के लिए 2 या अधिक अक्षर लिखें", noResults: "कोई परिणाम नहीं", pages: "पृष्ठ", projectsGroup: "परियोजनाएँ", searching: "खोज जारी है",
    notifications: "सूचनाएँ", noNotifications: "सब कुछ ताज़ा है", noNotificationsText: "अभी किसी बात पर ध्यान देने की ज़रूरत नहीं है।",
    needsAttention: "ध्यान आवश्यक", account: "खाता सेटिंग", shortcuts: "कीबोर्ड शॉर्टकट", roles: "भूमिकाएँ और पहुँच", signOut: "साइन आउट",
    language: "भाषा", scope: "दायरा", allScope: "सभी ज़िले (प्रशासन)", noScope: "कोई दायरा निर्धारित नहीं", profile: "खाता मेनू",
    close: "बंद करें", previewTitle: "खाता सेटिंग (पूर्वावलोकन)",
    previewText: "यह नकली डेटा के साथ केवल यूआई पूर्वावलोकन है, साइन-इन नहीं। असली कार्यक्षेत्र में यहाँ आपकी खाता प्रोफ़ाइल खुलती है।",
    previewSignOut: "पूर्वावलोकन मोड: साइन आउट करने के लिए कोई सत्र नहीं है।", breadcrumbHome: "होम",
    footerNote: "केवल निर्णय सहायता। कृत्रिम प्रदर्शन डेटा, किसी सरकारी प्रणाली से जुड़ा नहीं।",
    footerGuard: "जोखिम संकेत धोखाधड़ी का फ़ैसला नहीं है। डेटा की कमी का अर्थ कम कवरेज है, कम जोखिम नहीं।",
    rights: "सर्वाधिकार सुरक्षित।", footerNav: "फ़ुटर", navigated: "खुला पृष्ठ",
  },
};

let current = (() => {
  try { const v = window.localStorage.getItem(KEY); if (SUPPORTED.includes(v)) return v; } catch { /* storage unavailable */ }
  return "en";
})();
const listeners = new Set();
if (typeof document !== "undefined") document.documentElement.lang = current;

function setLangValue(next) {
  if (!SUPPORTED.includes(next) || next === current) return;
  current = next;
  try { window.localStorage.setItem(KEY, next); } catch { /* ignore */ }
  document.documentElement.lang = next;
  listeners.forEach((l) => l());
}

const subscribe = (cb) => { listeners.add(cb); return () => listeners.delete(cb); };

export function useLang() {
  const lang = useSyncExternalStore(subscribe, () => current, () => "en");
  const t = useCallback((key) => DICT[lang][key] ?? DICT.en[key] ?? key, [lang]);
  return { lang, setLang: setLangValue, t };
}
