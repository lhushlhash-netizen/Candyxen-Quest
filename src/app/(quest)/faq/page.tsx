"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ChevronDown,
  HelpCircle,
  Search,
  Sparkles,
} from "lucide-react";
import { useAppStore } from "@/components/AppStoreProvider";
import { SupportTicketPanel } from "@/components/SupportTicketPanel";
import {
  SculpturalCard,
  DepthLayer,
} from "@/components/studio3d/SculpturalCard";
import { SITE_DOMAIN, SITE_NAME } from "@/lib/config";

type FaqCategory = "all" | "general" | "payout" | "security" | "advertiser";

interface FaqItem {
  id: string;
  category: Exclude<FaqCategory, "all">;
  question: string;
  answer: string;
  steps?: string[];
}

const CATEGORIES: { key: FaqCategory; label: string }[] = [
  { key: "all", label: "Бүгд" },
  { key: "general", label: "Ерөнхий" },
  { key: "payout", label: "Шагнал татах" },
  { key: "security", label: "Аюулгүй байдал" },
  { key: "advertiser", label: "Захиалагч" },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: "what-is-candyxen",
    category: "general",
    question: `${SITE_NAME} Quest гэж ямар платформ бэ? Telegram даалгаврын луйвраас юугаараа өөр вэ?`,
    answer: `${SITE_NAME} (${SITE_DOMAIN}) нь Монгол хэрэглэгчдэд зориулсан судалгаа болон сошиал даалгавраас оноо цуглуулдаг 100% үнэгүй платформ юм. Манай систем хэзээ ч урьдчилгаа мөнгө, барьцаа эсвэл төлбөртэй эрх худалдаж авахыг шаарддаггүй.`,
    steps: [
      "Зөвхөн байгууллага, судлаач, брэндүүдийн захиалгат судалгаа болон даалгавраас оноо цуглуулна.",
      "Олсон оноогоо 10 оноо = 1 ₮ жишгээр тоглоомын цэнэглэлт эсвэл бэлэн мөнгө болгон татна.",
    ],
  },
  {
    id: "points-rate",
    category: "general",
    question: "Оноо хэрхэн мөнгө рүү хөрвөх вэ? Ямар шагналууд байгаа вэ?",
    answer:
      "Суурь ханш нь 10 оноо = 1 ₮ (жишээлбэл 50,000 оноо = 5,000 ₮) бөгөөд дараах шагналуудаас сонгон татаж болно:",
    steps: [
      "Mobile Legends (55, 86, 172 DIAMOND болон Weekly Diamond Pass — 5,700 ₮)",
      "PUBG Mobile (60 ба 325 UC), Free Fire (110 ба 310 DIAMOND), Genshin Impact, Valorant код",
      "Roblox Robux (70 Robux = 28,000 оноо, 100 Robux = 40,000 оноо — Plus Send шууд илгээлт)",
      "Бэлэн мөнгө (5,000–50,000 ₮ — өөрийн хадгалсан банкны данс руу)",
    ],
  },
  {
    id: "game-region-limits",
    category: "payout",
    question: "MLBB, PUBG Mobile, Free Fire, Genshin болон Valorant цэнэглүүлэхэд бүсийн хязгаарлалт бий юу?",
    answer:
      "Тийм. Манай автомат цэнэглэлт олон улсын албан ёсны сувгаар хийгддэг тул дараах бүсийн хязгаарлалтыг анхаарна уу:",
    steps: [
      "MLBB (Автомат цэнэглэлт): Индонез (ID), Малайз (MY), Филиппин (PH), Орос (RU), Сингапур (SG) бүсийн хаягт цэнэглэгдэхгүй. Таны Player ID болон Server ID-г шалгах үед бүсийг автоматаар шалгаж боломжгүй бол мэдэгдэнэ.",
      "PUBG Mobile (Global UC): Хятад, Япон, Солонгос, Тайвань болон Вьетнам бүсийн серверт цэнэглэгдэхгүй.",
      "Free Fire (Global): Зөвхөн Global бүсийн Player ID дээр шууд орно.",
      "Genshin Impact: Хятад (CN) серверээс бусад бүх бүсийн UID болон серверт (Asia/EU/NA) орно.",
      "Valorant (5 EUR Riot код / ~475 VP): EU/Global Riot бүсийн хаягт идэвхжих дижитал код бөгөөд олгогдсоны дараа буцаах боломжгүй.",
      "Таталт хийх цонх болгон дээр тухайн тоглоомын анхааруулга тодорхой харагдана.",
    ],
  },
  {
    id: "roblox-plus-send",
    category: "payout",
    question: "Roblox Plus Send-ээр Robux авахад юу анхаарах вэ?",
    answer:
      "Plus Send илгээлт хийлгэхийн тулд таны Roblox бүртгэлийн насны тохиргоо доорх шаардлагыг хангасан байх ёстой:",
    steps: [
      "16 ба түүнээс дээш настай бол: Roblox тохиргоондоо Age Check (нас баталгаажуулалт) хийсэн байх.",
      "16-аас доош настай бол: Эцэг эх эсвэл асран хамгаалагчийн хаягийг (Parent account) холбосон байх ба илгээгдсэн Robux-ийг эцэг эхийн хаягаас 7 хоногийн дотор зөвшөөрөх (Approve) шаардлагатай.",
      "Хүсэлт илгээхдээ Display Name бус зөвхөн жинхэнэ @Username нэрээ алдаагүй бичнэ үү.",
    ],
  },
  {
    id: "bank-fee",
    category: "payout",
    question: "Бэлэн мөнгө татахад банкны шимтгэл хасагдах уу?",
    answer:
      "Хаан Банк, Голомт, ХХБ зэрэг арилжааны банкны данс руу шилжүүлэхэд банк хоорондын гүйлгээний 50–200 ₮ шимтгэл татах дүнгээс хасагдана.",
    steps: [
      "Бэлэн мөнгө татахын тулд эхлээд Профайл (/profile#bank-payout) хэсэгт банкны данс болон эзэмшигчийн нэрээ нэг удаа хадгална уу.",
      "Хүсэлт хүлээгдэж буй төлөвт байвал Хэтэвч (/wallet) хэсгээс цуцалж оноогоо 100% буцаан авах боломжтой.",
    ],
  },
  {
    id: "ai-warnings",
    category: "security",
    question: "Яагаад судалгаа бөглөх үед анхааруулга гардаг вэ?",
    answer:
      "Судалгаа захиалагчид бодит, үнэ цэнтэй дүн өгөхийн тулд манай шалгалтын систем нээлттэй хариулт бүрийг асуулттай нь тулгаж шалгадаг.",
    steps: [
      "Хэрэв та асуулттай хамааралгүй зүйл бичих, утгагүй тэмдэгт оруулах эсвэл хяналтын асуултад андуурах тохиолдолд систем шууд хасалгүй эхлээд 2 удаа анхааруулж засах боломж олгоно.",
      "Хариултаа засаад үргэлжлүүлбэл оноо хэвийн орно; харин 2 анхааруулгыг үл хэрэгсэж давтаж илгээвэл тухайн судалгааны оноо хүчингүй болно.",
      "Гадны Offerwall (TimeWall / CPX)-ийн оноо 24–48 цаг хүлээгдэж орж болохыг анхаарна уу.",
    ],
  },
  {
    id: "referral-system",
    category: "general",
    question: "Найзаа уриад хэдэн хувийн урамшуулал авах вэ?",
    answer:
      "Хэтэвч (/wallet) хуудсанд байрлах өөрийн урилгын холбоосоор найзаа бүртгүүлснээр тэдний цуглуулсан онооны 3%–5%-ийг та нэмэлтээр авна (найзын чинь онооноос хасагдахгүй). 5+ найзад 4%, 15+ найзад 5% болон өснө.",
  },
  {
    id: "advertiser-orders",
    category: "advertiser",
    question: "Байгууллага болон судлаачид хэрхэн автомат судалгаа захиалах вэ?",
    answer:
      "Нэвтэрсний дараа 'Захиалга өгөх' (/advertise) хуудаснаас судалгаа эсвэл спонсор баннераа бүрэн автоматаар үүсгэж QPay-ээр төлмөгц шууд нийтэлнэ. Судалгааны үнэ суурь 350 ₮ + асуулт бүр 50 ₮ буюу 13 асуулт = 1,000 ₮/хүн байна.",
    steps: [
      "Захиалгын агуулгыг автоматаар шалгаж, вэб холбоос (линк) болон хэрэглэгчийн нууц мэдээлэл (РД, нууц үг, карт) асуухыг хатуу хориглоно.",
      "Төлбөр төлөгдмөгц QPay самбар дээр шууд эсвэл дараа нь хүссэн үедээ 'Судалгаа удирдах' (/advertise/manage) хуудаснаас Хувь хүн (B2C) эсвэл Байгууллагын (ААН регистр / хувиараа бизнес эрхлэгчийн РД) e-Баримт 3.0 үүсгэж, QR код болон 33 оронтой ДДТД-аа хэзээ ч харах, хэвлэх боломжтой.",
      "Захиалгын оролцогчийн тоо хүрэхгүй эсвэл эрт хаах бол шалгагдаж буй (pending) гүйцэтгэлийг нөөцөлснөөс үлдсэн квотод ногдох дүнг буцаана: оноогоор төлсөн захиалга зөвхөн оноогоор, харин QPay-ээр мөнгө төлсөн захиалга оноогоор эсвэл анх төлсөн эх данс руугаа (QPay гүйлгээ болон орлогын хуулгаар тулгаж) буцна.",
      "Спонсор баннерыг дараалалд хүлээгдэж байх үед цуцалбал 100%, нийтлэгдсэн (live) үед дуусахаас нь өмнө зогсоовол үлдсэн хугацаанд ногдох дүнг хувь тэнцүүлэн (pro-rata) буцаана.",
    ],
  },
  {
    id: "ebarimt-refund-rule",
    category: "advertiser",
    question:
      "e-Баримт гаргасны дараа судалгааны квот хүрэхгүй буцаалт хийвэл яах вэ?",
    answer:
      "Монголын eBarimt 3.0 системд баримтын дүнг хэсэгчлэн засах боломжгүй тул буцаалтын төрлөөс хамаарч дараах албан ёсны журмаар шийдвэрлэнэ:",
    steps: [
      "Бүрэн буцаалт (0 хүн бөглөсөн): Өмнөх e-Баримтыг QPay eBarimt API / ebarimt.mn дээр цуцалсны (CANCELLED) дараа 100% анх төлсөн данс руу шилжүүлнэ.",
      "Хэсэгчилсэн буцаалт (жишээ нь 50-аас 30 бөглөсөн): Анхны e-Баримтыг цуцалж (ААН баримт бол хүлээн авагч тал ebarimt.mn дээр зөвшөөрнө), гүйцэтгэсэн 30 хүний дүнгээр шинэ e-Баримтыг оператор ebarimt.mn мерчант самбараас гараар дахин олгоод үлдсэн 20 хүний дүнг эх данс руу буцаана.",
      "Татварын хугацаа хаагдсан эсвэл ААН цуцлалт батлаагүй бол давхар татвар үүсгэхгүйн тулд бэлэн мөнгө буцаах боломжгүй ба үлдсэн дүнг 100% онооны кредитээр буцаана. Дэлгэрэнгүйг /refund-policy хуудаснаас үзнэ үү.",
    ],
  },
];

export default function FaqPage() {
  const { isAuthenticated } = useAppStore();
  const [category, setCategory] = useState<FaqCategory>("all");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string>(FAQ_ITEMS[0].id);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FAQ_ITEMS.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (!q) return true;
      const hay = `${item.question} ${item.answer} ${(item.steps ?? []).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [category, query]);

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted hover:text-text"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Нүүр хуудас руу буцах
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="#support"
            className="ink-btn-secondary h-8 rounded-full px-4 text-xs font-semibold"
          >
            Хүсэлт илгээх ↓
          </a>
          <Link
            href={isAuthenticated ? "/redeem" : "/auth?mode=register"}
            className="ink-btn-primary h-8 rounded-full px-4 text-xs font-semibold"
        >
          {isAuthenticated ? "Шагнал татах" : "Эхлэх"}
        </Link>
        </div>
      </div>

      {/* Header Banner */}
      <SculpturalCard className="p-6 sm:p-8 space-y-4">
        <DepthLayer depth="float" className="space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-accent-border bg-accent-soft px-3 py-1 text-[11px] font-semibold text-accent-text">
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Түгээмэл асуулт &amp; Гарын авлага</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-text">
            Хэрэглэгчийн тусламж &amp; Заавар
          </h1>
          <p className="text-xs sm:text-sm text-text-muted max-w-2xl leading-relaxed">
            Тоглоомын бүсийн хязгаарлалт, Roblox Plus Send шаардлага, банкны
            шимтгэл, AI чанарын шалгалт болон захиалгын e-Баримттай холбоотой
            дэлгэрэнгүй мэдээлэл.
          </p>
        </DepthLayer>
      </SculpturalCard>

      {/* Search + Category Pills */}
      <section className="space-y-3">
        <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-4 h-4 w-4 text-text-subtle"
            aria-hidden="true"
          />
          <label htmlFor="faq_search_input" className="visually-hidden">
            Асуултаас хайх
          </label>
          <input
            id="faq_search_input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Хайх үг оруулах (Roblox, MLBB, банк, e-Баримт)..."
            className="h-11 w-full rounded-full border border-border bg-surface pl-11 pr-4 text-sm text-text placeholder:text-text-subtle focus:border-accent focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((cat) => {
            const active = category === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => setCategory(cat.key)}
                className={`min-h-[34px] rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? "border-accent-border bg-accent text-accent-fg"
                    : "border-border bg-surface text-text-muted hover:text-text hover:border-border-strong"
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Accordion List */}
      <section className="space-y-2.5" aria-label="Асуулт ба хариулт">
        {filteredItems.length === 0 ? (
          <div className="ink-card p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-text">
              Таны хайлтад тохирох асуулт олдсонгүй
            </p>
            <p className="text-xs text-text-muted">
              Өөр түлхүүр үгээр хайж үзэх эсвэл «Бүгд» ангиллыг сонгоно уу.
            </p>
          </div>
        ) : (
          filteredItems.map((item, idx) => {
            const isOpen = openId === item.id;
            const catLabel =
              CATEGORIES.find((c) => c.key === item.category)?.label ?? "";
            return (
              <div
                key={item.id}
                className={`ink-card overflow-hidden transition-colors ${
                  isOpen ? "border-accent-border" : "hover:border-border-strong"
                }`}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`faq-panel-${item.id}`}
                  onClick={() => setOpenId(isOpen ? "" : item.id)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left cursor-pointer"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="mt-0.5 font-mono text-xs font-bold text-accent-text shrink-0">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <div className="space-y-1 min-w-0">
                      <span className="inline-block rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-text-subtle">
                        {catLabel}
                      </span>
                      <h2 className="text-sm sm:text-base font-bold text-text leading-snug">
                        {item.question}
                      </h2>
                    </div>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 text-text-muted shrink-0 transition-transform duration-200 ${
                      isOpen ? "rotate-180 text-accent-text" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {isOpen && (
                  <div
                    id={`faq-panel-${item.id}`}
                    className="border-t border-border/80 bg-surface-2/40 px-5 py-4 space-y-3 text-xs sm:text-sm text-text-muted leading-relaxed"
                  >
                    <p>{item.answer}</p>
                    {item.steps && item.steps.length > 0 && (
                      <ul className="space-y-1.5 pl-1">
                        {item.steps.map((step, stepIdx) => (
                          <li key={stepIdx} className="flex items-start gap-2">
                            <Sparkles
                              className="mt-1 h-3.5 w-3.5 text-accent-text shrink-0"
                              aria-hidden="true"
                            />
                            <span>{step}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>

      {/* Direct Support Ticket Form */}
      <SupportTicketPanel />
    </div>
  );
}
