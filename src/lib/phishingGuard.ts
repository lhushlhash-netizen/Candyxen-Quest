export interface UrlSafetyReport {
  ok: boolean;
  risk: "safe" | "blocked";
  reasons: string[];
  normalizedUrl?: string;
}

const URL_SHORTENER_DOMAINS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "cutt.ly",
  "rb.gy",
  "is.gd",
  "v.gd",
  "shorturl.at",
  "rebrand.ly",
  "ow.ly",
  "clck.ru",
  "s.id",
  "tiny.cc",
  "bl.ink",
  "buff.ly",
  "adf.ly",
  "qrco.de",
  "shrtco.de",
  "l.wl.co",
  "short.io",
  "bit.do",
  "mcaf.ee",
  "su.pr",
  "u.to",
  "x.co",
  "chilp.it",
  "lnkd.in",
  "fb.me",
  "youtu.be",
]);

const HIGH_RISK_TLDS = new Set([
  "tk",
  "ml",
  "ga",
  "cf",
  "gq",
  "zip",
  "mov",
  "top",
  "xyz",
  "click",
  "loan",
  "buzz",
  "cam",
  "cfd",
  "sbs",
  "icu",
  "rest",
  "work",
]);

const PROTECTED_BRANDS: Array<{ keyword: string; officialRoots: string[] }> = [
  { keyword: "roblox", officialRoots: ["roblox.com", "rbx.gg"] },
  { keyword: "robux", officialRoots: ["roblox.com"] },
  { keyword: "khanbank", officialRoots: ["khanbank.com"] },
  { keyword: "golomt", officialRoots: ["golomtbank.com", "egolomt.mn"] },
  { keyword: "tdbm", officialRoots: ["tdbm.mn"] },
  { keyword: "xacbank", officialRoots: ["xacbank.mn"] },
  { keyword: "statebank", officialRoots: ["statebank.mn"] },
  { keyword: "qpay", officialRoots: ["qpay.mn"] },
  { keyword: "monpay", officialRoots: ["monpay.mn"] },
  { keyword: "emongolia", officialRoots: ["e-mongolia.mn"] },
  { keyword: "mlbb", officialRoots: ["mobilelegends.com", "moonton.com"] },
  { keyword: "mobilelegends", officialRoots: ["mobilelegends.com", "moonton.com"] },
  { keyword: "moonton", officialRoots: ["moonton.com", "mobilelegends.com"] },
  { keyword: "pubg", officialRoots: ["pubgmobile.com", "pubg.com", "krafton.com"] },
  { keyword: "krafton", officialRoots: ["krafton.com", "pubg.com"] },
  { keyword: "freefire", officialRoots: ["ff.garena.com", "garena.com"] },
  { keyword: "garena", officialRoots: ["garena.com"] },
  { keyword: "genshin", officialRoots: ["genshin.hoyoverse.com", "hoyoverse.com", "mihoyo.com"] },
  { keyword: "hoyoverse", officialRoots: ["hoyoverse.com"] },
  { keyword: "valorant", officialRoots: ["playvalorant.com", "riotgames.com"] },
  { keyword: "riotgames", officialRoots: ["riotgames.com", "playvalorant.com"] },
  { keyword: "candyxen", officialRoots: ["candyxen.mn", "candyxen.com"] },
  { keyword: "telegram", officialRoots: ["t.me", "telegram.org", "telegram.me"] },
  { keyword: "facebook", officialRoots: ["facebook.com", "fb.com"] },
  { keyword: "instagram", officialRoots: ["instagram.com"] },
  { keyword: "tiktok", officialRoots: ["tiktok.com"] },
  { keyword: "google", officialRoots: ["google.com", "youtube.com", "forms.gle"] },
];

const LURE_HOST_PATTERN =
  /(free-?robux|free-?diamond|free-?uc|claim-?prize|verify-?bank|login-?verify|wallet-?connect|seed-?phrase|airdrop-?claim)/i;

const DANGEROUS_PATH_RE =
  /(\.(?:apk|exe|msi|bat|ps1|scr|dmg|zip|rar)(?:$|[?#])|\/(?:seed-?phrase|wallet-?connect|verify-?account|login-?verify|claim-?free))/i;

function normalizeLeetspeak(host: string): string {
  return host
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/1/g, "l")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .replace(/7/g, "t");
}

function matchesRootDomain(hostname: string, root: string): boolean {
  const h = hostname.toLowerCase();
  const r = root.toLowerCase();
  return h === r || h.endsWith(`.${r}`);
}

function isIpOrLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    h === "localhost" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h.endsWith(".localhost") ||
    h.endsWith(".lan")
  ) {
    return true;
  }
  // IPv4 literal
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)) return true;
  // IPv6 literal
  if (h.includes(":")) return true;
  // Hex / decimal obfuscated host (e.g., 0x7f000001 or 2130706433)
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(h)) return true;
  return false;
}

/**
 * Hardened phishing & malicious URL inspector for external task/banner/offer links.
 */
export function inspectTaskUrlSafety(
  rawUrl: string | undefined,
  opts?: { allowRelative?: boolean }
): UrlSafetyReport {
  const trimmed = (rawUrl ?? "").trim();
  if (!trimmed) {
    return { ok: true, risk: "safe", reasons: [] };
  }

  if (trimmed.length > 500) {
    return {
      ok: false,
      risk: "blocked",
      reasons: ["Холбоосын урт зөвшөөрөгдөх хэмжээнээс хэтэрсэн байна."],
    };
  }

  // Safe relative path allowance (primarily for internal sponsor banner links like "/advertise")
  if (opts?.allowRelative && trimmed.startsWith("/")) {
    if (
      trimmed.startsWith("//") ||
      trimmed.includes("\\") ||
      /[\u0000-\u001F\u007F\s<>]/.test(trimmed)
    ) {
      return {
        ok: false,
        risk: "blocked",
        reasons: ["Дотоод замын бүтэц аюултай тэмдэгт агуулж байна."],
      };
    }
    return {
      ok: true,
      risk: "safe",
      reasons: [],
      normalizedUrl: trimmed,
    };
  }

  const reasons: string[] = [];

  if (/[\u200B-\u200F\uFEFF\r\n\0]/.test(trimmed)) {
    reasons.push("Нуугдмал тэмдэгт агуулсан сэжигтэй холбоос хориотой.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      risk: "blocked",
      reasons: ["Зөвхөн хүчинтэй https:// холбоос оруулна уу."],
    };
  }

  if (parsed.protocol !== "https:") {
    reasons.push("Зөвхөн шифрлэгдсэн HTTPS (https://) холбоос зөвшөөрнө.");
  }

  if (parsed.username || parsed.password || trimmed.includes("@")) {
    // Allow YouTube/TikTok handle paths like https://youtube.com/@channel,
    // while strictly blocking "@" in the authority section before path.
    const authorityPart = trimmed.replace(/^https?:\/\//i, "").split(/[/?#]/)[0] ?? "";
    if (authorityPart.includes("@") || parsed.username || parsed.password) {
      reasons.push("Холбоос дотор нэвтрэх эрх/@ орлуулах фишинг мэхлэлт илэрлээ.");
    }
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname.length > 100 || !hostname.includes(".")) {
    reasons.push("Хүчингүй эсвэл хэт урт домэйн хаяг байна.");
  }

  if (isIpOrLocalHostname(hostname)) {
    reasons.push("IP хаяг эсвэл дотоод серверийн холбоос (localhost/IP) хориотой.");
  }

  if (hostname.includes("xn--") || /[^\x20-\x7E]/.test(hostname)) {
    reasons.push("IDN / Punycode ижил төстэй үсгээр төөрөгдүүлэх домэйн хориотой.");
  }

  const labels = hostname.split(".").filter(Boolean);
  if (labels.length >= 5) {
    reasons.push("Хэт олон дэд домэйнтэй (subdomain) сэжигтэй хаяг байна.");
  }

  for (const shortener of URL_SHORTENER_DOMAINS) {
    if (matchesRootDomain(hostname, shortener)) {
      reasons.push(
        `Богиносгосон/нуугдмал холбоос (${shortener}) фишинг эрсдэлтэй тул хориотой.`
      );
      break;
    }
  }

  const tld = labels[labels.length - 1] ?? "";
  if (tld && HIGH_RISK_TLDS.has(tld)) {
    reasons.push(
      `Өндөр эрсдэлтэй домэйн бүс (.${tld}) фишинг хамгаалалтаар хориглогдлоо.`
    );
  }

  const compactLeetHost = normalizeLeetspeak(hostname).replace(/[-.]/g, "");
  for (const brand of PROTECTED_BRANDS) {
    if (compactLeetHost.includes(brand.keyword)) {
      const isOfficial = brand.officialRoots.some((root) =>
        matchesRootDomain(hostname, root)
      );
      if (!isOfficial) {
        reasons.push(
          `Албан ёсны бус хуурамч брэнд дуурайсан домэйн («${hostname}») илэрлээ.`
        );
        break;
      }
    }
  }

  if (LURE_HOST_PATTERN.test(hostname)) {
    reasons.push("Хуурамч урамшуулал/баталгаажуулалтын сэжигтэй домэйн байна.");
  }

  const pathAndQuery = `${parsed.pathname}${parsed.search}`;
  if (DANGEROUS_PATH_RE.test(pathAndQuery)) {
    reasons.push(
      "Аюултай файл татах (.apk/.exe) эсвэл нууц үг/түлхүүр цуглуулах зам илэрлээ."
    );
  }

  if (reasons.length > 0) {
    return {
      ok: false,
      risk: "blocked",
      reasons: Array.from(new Set(reasons)),
    };
  }

  return {
    ok: true,
    risk: "safe",
    reasons: [],
    normalizedUrl: parsed.toString(),
  };
}
