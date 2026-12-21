import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  EyeOff,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { CandyxenMark } from "@/components/brand/CandyxenMark";
import {
  OPERATOR_ADDRESS,
  OPERATOR_LEGAL_NAME,
  OPERATOR_REG_NO,
  SITE_DOMAIN,
  SITE_NAME,
  SITE_URL,
  SUPPORT_EMAIL,
} from "@/lib/config";

export const metadata: Metadata = {
  title: `Нууцлалын бодлого — ${SITE_NAME} Quest`,
  description: `${SITE_NAME} (${SITE_DOMAIN}) платформын хэрэглэгчийн хувийн мэдээллийг цуглуулах, боловсруулах, хамгаалах болон устгах хууль зүйн журам.`,
};

const LAST_UPDATED = "2026-12-20";

const TOC_ITEMS = [
  { id: "p-1", label: "1. Ерөнхий заалт ба Мэдээлэл хариуцагч" },
  { id: "p-2", label: "2. Цуглуулдаг ба Огт цуглуулдаггүй мэдээлэл" },
  { id: "p-3", label: "3. Мэдээлэл боловсруулах хууль ёсны үндэслэл ба Зөвшөөрөл" },
  { id: "p-4", label: "4. Насанд хүрээгүй хэрэглэгч (13–17 нас)" },
  { id: "p-5", label: "5. Судалгааны нууцлал (k-Anonymity & PII шүүлтүүр)" },
  { id: "p-6", label: "6. Хиймэл оюун (AI) ба Гуравдагч талд дамжуулах нөхцөл" },
  { id: "p-7", label: "7. Күүки (Cookies), Төхөөрөмжийн бүртгэл ба Хадгалах хугацаа" },
  { id: "p-8", label: "8. Кибер аюулгүй байдал ба Зөрчил мэдэгдэх журам" },
  { id: "p-9", label: "9. Мэдээллийн эзний эрх, Устгах хүсэлт ба Гомдол" },
];

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted hover:text-text"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Нүүр хуудас руу буцах
        </Link>
        <Link
          href="/terms"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-text hover:underline"
        >
          Үйлчилгээний нөхцөл үзэх
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {/* Quick Summary Trio */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="ink-card p-4 space-y-1.5">
          <ShieldCheck className="h-4 w-4 text-good" aria-hidden="true" />
          <p className="text-xs font-bold text-text">
            Бичиг баримт, РД авахгүй
          </p>
          <p className="text-[11px] text-text-muted leading-relaxed">
            Иргэний үнэмлэх, регистрийн дугаар, банкны ПИН болон нууц үг
            огт шаардахгүй.
          </p>
        </div>
        <div className="ink-card p-4 space-y-1.5">
          <EyeOff className="h-4 w-4 text-accent-text" aria-hidden="true" />
          <p className="text-xs font-bold text-text">
            k-Anonymity нууцлал
          </p>
          <p className="text-[11px] text-text-muted leading-relaxed">
            Судалгааны тайлан нэр ус, ID, IP хаяггүйгээр зөвхөн нэгтгэсэн
            дүнгээр гарна.
          </p>
        </div>
        <div className="ink-card p-4 space-y-1.5">
          <Trash2 className="h-4 w-4 text-gold" aria-hidden="true" />
          <p className="text-xs font-bold text-text">
            Хуулбар авах ба Устгах эрх
          </p>
          <p className="text-[11px] text-text-muted leading-relaxed">
            Та зөвшөөрлөө цуцлах эсвэл бүртгэлээ бүрмөсөн устгах бүрэн
            эрхтэй.
          </p>
        </div>
      </div>

      <article className="ink-card p-6 sm:p-8 space-y-7 text-sm text-text leading-relaxed">
        <header className="border-b border-border pb-5 space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-surface-2 px-3 py-1">
            <CandyxenMark className="h-4 w-auto shrink-0" />
            <span className="font-mono text-[11px] font-semibold text-text">
              <span translate="no">{SITE_NAME}</span>
              <span className="text-text-subtle"> · </span>
              <span className="text-accent-text">{SITE_DOMAIN}</span>
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-text">
            Нууцлалын бодлого
          </h1>
          <p className="font-mono text-xs text-text-muted">
            Хүчинтэй хугацаа · Шинэчилсэн огноо: {LAST_UPDATED}
          </p>
        </header>

        <nav
          aria-label="Агуулга"
          className="rounded-xl border border-border bg-surface-2 p-4 space-y-2"
        >
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-text-subtle">
            Агуулга
          </p>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
            {TOC_ITEMS.map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  className="text-text-muted hover:text-accent-text transition-colors"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <section id="p-1" className="scroll-mt-24 space-y-3">
          <h2 className="text-base font-bold text-text">
            1. Ерөнхий заалт ба Мэдээлэл хариуцагч
          </h2>
          <p className="text-text-muted">
            Энэхүү Нууцлалын бодлого нь{" "}
            <strong className="text-text">{SITE_NAME} Quest</strong> (
            <span className="font-mono">{SITE_DOMAIN}</span> болон холбогдох{" "}
            <span className="font-mono">candyxen.com</span> нэвтрэх хуудас,
            цаашид &ldquo;Платформ&rdquo; эсвэл &ldquo;Мэдээлэл хариуцагч&rdquo;
            гэх) вэбсайтаас Монгол Улсын{" "}
            <strong className="text-text">
              Хүний хувийн мэдээлэл хамгаалах тухай хууль (2021)
            </strong>{" "}
            болон{" "}
            <strong className="text-text">
              Кибер аюулгүй байдлын тухай хууль
            </strong>
            -д нийцүүлэн хэрэглэгчийн хувийн мэдээллийг цуглуулах, ашиглах,
            хадгалах, дамжуулах, хамгаалах болон устгах харилцааг зохицуулна.
          </p>
          <div className="rounded-xl border border-border bg-surface-2 p-4 text-xs text-text-muted space-y-1">
            <p className="font-semibold text-text">
              Мэдээлэл хариуцагчийн мэдээлэл
            </p>
            <p>
              Нэр: <strong className="text-text">{OPERATOR_LEGAL_NAME}</strong>
            </p>
            <p>
              Бүртгэл / Регистр:{" "}
              <strong className="text-text">{OPERATOR_REG_NO}</strong>
            </p>
            <p>
              Хаяг: <strong className="text-text">{OPERATOR_ADDRESS}</strong>
            </p>
            <p>
              Албан ёсны и-мэйл:{" "}
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="font-mono text-accent-text hover:underline"
              >
                {SUPPORT_EMAIL}
              </a>
            </p>
          </div>
        </section>

        <section id="p-2" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            2. Цуглуулдаг ба Огт цуглуулдаггүй мэдээлэл
          </h2>
          <p className="text-text-muted">
            Хүний хувийн мэдээлэл хамгаалах тухай хуулийн 4.1.11, 4.1.14-т
            зааснаар бид зөвхөн үйлчилгээ үзүүлэхэд зайлшгүй шаардлагатай доорх
            мэдээллийг цуглуулна:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-text-muted">
            <li>
              <strong className="text-text">Цахим тодорхойлогч ба бүртгэл:</strong>{" "}
              Нэвтрэх нэр, и-мэйл хаяг, харагдах хоч нэр (Профайл дээр нууцалж
              болно), урилгын код болон нэг чиглэлт шифрээр хамгаалагдсан нууц
              үг.
            </li>
            <li>
              <strong className="text-text">
                Бүртгэл идэвхжүүлэхэд заавал бөглөх мэдээлэл:
              </strong>{" "}
              Давхар бүртгэлээс хамгаалах{" "}
              <strong className="text-text">8 оронтой утасны дугаар</strong>{" "}
              болон тохирох судалгаа санал болгоход ашиглах{" "}
              <strong className="text-text">насны бүлэг</strong>,{" "}
              <strong className="text-text">ажил/суралцах төлөв</strong>,{" "}
              <strong className="text-text">байршил</strong> (Улаанбаатар/орон
              нутаг). Демографик сонголтыг 30 хоногт 1 удаа өөрчлөх хязгаартай.
            </li>
            <li>
              <strong className="text-text">Шагнал татах хүлээн авагч:</strong>{" "}
              Таны өөрийн хүсэлтээр оруулсан тоглоомын ID (MLBB, PUBG, Free
              Fire, Genshin Impact), Valorant дижитал код хүлээн авах и-мэйл/бүс,
              Roblox @Username эсвэл шагнал хүлээн авах банкны дансны дугаар
              (IBAN), эзэмшигчийн нэр.
            </li>
            <li>
              <strong className="text-text">
                Нотлох зураг ба тусламжийн хавсралт:
              </strong>{" "}
              Сошиал даалгавар баталгаажуулахад илгээсэн дэлгэцийн зураг
              (давхцлаас сэргийлэх MD5 хаштай хамт) болон тусламжийн хүсэлт
              (Support Ticket)-д хавсаргасан зураг.
            </li>
            <li>
              <strong className="text-text">Зөрчлөөс сэргийлэх техник өгөгдөл:</strong>{" "}
              Хуурамч олон бүртгэл, бот, VPN-ээс хамгаалах зорилгоор
              төхөөрөмжийн код (device hash), IP хаяг, судалгаа бөглөх
              хурд/хэмнэлийн лог, мөн бүртгэл устгасны дараах и-мэйл/утасны нэг
              чиглэлт <code className="font-mono text-xs">SHA-256</code>{" "}
              хамгаалалтын хаш ба банк/тоглоомын дансны давхцлын түгжээ.
            </li>
            <li>
              <strong className="text-text">ОГТ цуглуулдаггүй мэдээлэл:</strong>{" "}
              Монгол Улсын регистрийн дугаар (хувь хүн), иргэний үнэмлэх/паспортын
              зураг, биометр өгөгдөл, банкны картын CVV/PIN код болон шаардлагагүй
              эмзэг мэдээллийг хэзээ ч шаардахгүй.
            </li>
          </ul>
        </section>

        <section id="p-3" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            3. Мэдээлэл боловсруулах хууль ёсны үндэслэл ба Зөвшөөрөл
          </h2>
          <p className="text-text-muted">
            Хүний хувийн мэдээлэл хамгаалах тухай хуулийн 7 болон 8 дугаар
            зүйлд зааснаар таны мэдээллийг зөвхөн (а) таны өөрийн илэрхий
            цахим зөвшөөрлөөр эсвэл (б) Платформын үйлчилгээг үзүүлэх гэрээний
            үүргийг биелүүлэх (оноо тооцох, шагнал шилжүүлэх, залилангаас
            хамгаалах) зорилгоор цуглуулж боловсруулна. Хэрэглэгчийн эс
            үйлдэхүйг зөвшөөрөлд тооцохгүй (Хуулийн 8.6), зөвшөөрсөн баримтыг
            системд бүртгэлтэй хадгална (Хуулийн 8.9). Зөвшөөрлөөс татгалзсан
            тохиолдолд тухайн шаардлагатай бүртгэл буюу таталтын үйлчилгээг
            хүргэх боломжгүй болно.
          </p>
        </section>

        <section id="p-4" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            4. Насанд хүрээгүй хэрэглэгч (13–17 нас)
          </h2>
          <p className="text-text-muted">
            Монгол Улсын{" "}
            <strong className="text-text">Иргэний хуулийн 15–17 дугаар зүйл</strong>{" "}
            болон{" "}
            <strong className="text-text">
              Хүний хувийн мэдээлэл хамгаалах тухай хуулийн 8.5 дугаар зүйл
            </strong>
            -д зааснаар 18 насанд хүрээгүй (13–17 настай) этгээдийн хувийн
            мэдээллийг цуглуулах, боловсруулах, ашиглахад{" "}
            <strong className="text-text">
              хууль ёсны төлөөлөгч буюу эцэг, эх, харгалзан дэмжигчийн урьдчилсан
              зөвшөөрөл
            </strong>{" "}
            зайлшгүй шаардлагатай. 13 нас хүрээгүй хүүхэд бүртгүүлэхийг
            хориглоно. Эцэг эх, асран хамгаалагч хүсэлт гаргавал холбогдох
            насанд хүрээгүй хэрэглэгчийн бүртгэл болон мэдээллийг нэн даруй
            устгана.
          </p>
        </section>

        <section id="p-5" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            5. Судалгааны нууцлал (k-Anonymity &amp; PII шүүлтүүр)
          </h2>
          <p className="text-text-muted">
            Захиалагч байгууллага, судлаач тал руу хэрэглэгчийн нэр, и-мэйл,
            төхөөрөмжийн код, IP хаяг огт дамжуулахгүй. Систем судалгаа
            бүрийн урсгалыг дарааллаар нь хольж, хамгийн багадаа 5 бодит
            оролцогч бөглөсний дараа (k-Anonymity) зөвхөн нэгтгэсэн статистик
            тайлан гаргадаг. Мөн нээлттэй хариулт дотор санамсаргүй бичсэн
            утасны дугаар, и-мэйлийг автоматаар нууцална.
          </p>
        </section>

        <section id="p-6" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            6. Хиймэл оюун (AI) ба Гуравдагч талд дамжуулах нөхцөл
          </h2>
          <p className="text-text-muted">
            Хүний хувийн мэдээлэл хамгаалах тухай хуулийн 8.11 болон 14.1 дүгээр
            зүйлд нийцүүлэн зөвхөн үйлчилгээ гүйцэтгэх, баталгаажуулах хүрээнд
            доорх техникийн түншүүдэд зайлшгүй хэсгийг дамжуулна:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-text-muted">
            <li>
              <strong className="text-text">
                Vercel, Supabase &amp; Cloudflare:
              </strong>{" "}
              Вэб байршуулалт (Hosting/Edge), өгөгдлийн сан, нэвтрэлт болон бот
              хамгаалалт (Turnstile).
            </li>
            <li>
              <strong className="text-text">
                И-мэйл хүргэлтийн үйлчилгээ ба Telegram Bot API:
              </strong>{" "}
              Нууц үг сэргээх холбоос болон системийн мэдэгдэл илгээхэд (SMS
              нууц үг сэргээлт ашиглахгүй) и-мэйл хүргэлтийн суваг, харин
              Telegram даалгаврын гишүүнчлэл баталгаажуулалт ба админ мэдэгдэлд
              Telegram Bot API ашиглана.
            </li>
            <li>
              <strong className="text-text">
                VPN/Proxy илрүүлэгч аюулгүй байдлын систем:
              </strong>{" "}
              Олон бүртгэл болон залилангаас сэргийлэх зорилгоор холболтын IP
              хаягийн эрсдэлийг шалгахад зөвхөн IP хаяг дамжуулна.
            </li>
            <li>
              <strong className="text-text">
                Автомат AI чанарын шалгалтын систем:
              </strong>{" "}
              Судалгааны нээлттэй хариулт болон захиалгын аюулгүй байдлыг
              шалгахад хэрэглэгчийн нэр, и-мэйл, утас, банкны данс зэрэг хувийн
              мэдээллийг салгаж зөвхөн асуулт-хариултын текстийг спам, prompt
              injection болон PII алдагдлаас хамгаалах зорилгоор тухайн AI
              үйлчилгээ үзүүлэгчийн API нууцлалын бодлогын хүрээнд шалгана.
            </li>
            <li>
              <strong className="text-text">
                QPay, Тоглоомын цэнэглэлтийн олон улсын түнш суваг ба Offerwall
                (TimeWall, CPX Research):
              </strong>{" "}
              Захиалагчийн төлбөр болон e-Баримт үүсгэх (QPay), тоглоомын
              автомат цэнэглэлт илгээх, эсвэл гадны даалгаврын оноо тооцох (
              <code className="font-mono">user_id</code>). Гадны Offerwall нь
              тухайн компанийн өөрийн нууцлалын бодлогоор зохицуулагдана.
            </li>
          </ul>
        </section>

        <section id="p-7" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            7. Күүки (Cookies), Төхөөрөмжийн бүртгэл ба Хадгалах хугацаа
          </h2>
          <p className="text-text-muted">
            Платформ нь гуравдагч талын сурталчилгаа мөрдөгч күүки ашиглахгүй;
            зөвхөн нэвтрэлт хадгалах аюулгүй <code className="font-mono">HttpOnly</code>{" "}
            күүки болон гэрэл/харанхуй горим, судалгааны түр явцыг хадгалах
            браузерын санах ой ашиглана. Бүртгэлийн мэдээллийг таны бүртгэл
            идэвхтэй байх хугацаанд хадгална. Бүртгэлээ устгасан ч санхүү,
            нягтлан бодох болон татварын хуулийн шаардлагаар гүйлгээ, төлбөр,
            захиалгын бүртгэлийг 5 жилийн хугацаанд, харин дахин бүртгүүлж
            урамшуулал залилахаас сэргийлэх нэг чиглэлт{" "}
            <code className="font-mono text-xs">SHA-256</code> и-мэйл/утасны хаш
            болон дансны давхцлын түгжээг (
            <code className="font-mono text-xs">payout_accounts</code>) байнгын
            хугацаагаар хадгална.
          </p>
        </section>

        <section id="p-8" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            8. Кибер аюулгүй байдал ба Зөрчил мэдэгдэх журам
          </h2>
          <p className="text-text-muted">
            Бүх өгөгдөл HTTPS/TLS шифрлэлтээр дамжиж, Row-Level Security (RLS)
            болон эрхийн хязгаарлалттай серверт хадгалагдана. Нууц үгийг
            нэг чиглэлт хамгаалалтаар хувирган хадгалдаг тул хэн ч эх нууц үгийг
            унших боломжгүй. Мэдээллийн аюулгүй байдлын ноцтой зөрчил буюу
            халдага гарсан тохиолдолд бид Хуулийн 22.2, 25.1.3-т зааснаар
            нөлөөлөлд өртсөн хэрэглэгч болон эрх бүхий байгууллагад нэн даруй
            мэдэгдэж хамгаалалтын арга хэмжээ авна.
          </p>
        </section>

        <section id="p-9" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            9. Мэдээллийн эзний эрх, Устгах хүсэлт ба Гомдол
          </h2>
          <p className="text-text-muted">
            Хуулийн 15 болон 16 дугаар зүйлд зааснаар та өөрийн мэдээлэлтэй
            танилцах, цахим хуулбар үнэ төлбөргүй авах, засварлуулах, боловсруулалтыг
            зогсоох болон{" "}
            <Link
              href="/profile"
              className="font-semibold text-accent-text hover:underline"
            >
              Профайл
            </Link>{" "}
            хуудсаар эсвэл{" "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-mono text-accent-text hover:underline"
            >
              {SUPPORT_EMAIL}
            </a>{" "}
            хаягаар хандан бүртгэлээ устгуулах эрхтэй (ажлын 3 хоногт
            шийдвэрлэнэ).{" "}
            <strong className="text-text">Устгах үйлдлийн хязгаарлалт:</strong>{" "}
            Хүлээгдэж буй (<code className="font-mono text-xs">pending</code>/
            <code className="font-mono text-xs">processing</code>) шагнал
            таталттай эсвэл зөрчлөөс болж хаагдсан (
            <code className="font-mono text-xs">banned</code>) бүртгэлийг өөрөө
            устгах боломжгүй. Мөн гүйлгээ, захиалга эсвэл даалгаврын түүхтэй
            бүртгэл нь физикээр бүрэн арилагдахгүй, харин нэр, и-мэйл, утас
            зэрэг хувийн тодорхойлогч мэдээллийг цэвэрлэн{" "}
            <strong className="text-text">
              нэр хаяггүйжүүлсэн (anonymized/tombstoned)
            </strong>{" "}
            төлөвт шилжүүлнэ (төлбөртэй судалгааны нэр хаяггүй статистик дүн
            хадгалагдана). Устгасан и-мэйл, утасны нэг чиглэлт{" "}
            <code className="font-mono text-xs">SHA-256</code> хаш нь дахин
            бүртгүүлэхээс сэргийлж байнгын хадгалагдана. Таны эрх зөрчигдсөн
            гэж үзвэл{" "}
            <strong className="text-text">
              Монгол Улсын Хүний эрхийн Үндэсний Комисс (ХЭҮК)
            </strong>{" "}
            болон эрх бүхий шүүхэд гомдол гаргах эрхтэй.{" "}
            <a
              href={SITE_URL}
              className="font-mono text-accent-text hover:underline"
            >
              {SITE_DOMAIN}
            </a>
            .
          </p>
        </section>
      </article>
    </div>
  );
}
