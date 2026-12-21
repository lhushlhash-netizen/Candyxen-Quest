import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import { CandyxenMark } from "@/components/brand/CandyxenMark";
import {
  OPERATOR_ADDRESS,
  OPERATOR_LEGAL_NAME,
  OPERATOR_REG_NO,
  POINTS_PER_MNT,
  SITE_DOMAIN,
  SITE_NAME,
  SUPPORT_EMAIL,
} from "@/lib/config";

export const metadata: Metadata = {
  title: `Үйлчилгээний нөхцөл — ${SITE_NAME} Quest`,
  description: `${SITE_NAME} (${SITE_DOMAIN}) платформын гишүүнчлэл, оноо, тоглоомын цэнэглэлт, захиалга, e-Баримт болон хуулийн хариуцлагын нөхцөл.`,
};

const LAST_UPDATED = "2026-12-20";

const TOC_ITEMS = [
  { id: "t-1", label: "1. Ерөнхий нөхцөл, Хамрах хүрээ ба Оператор" },
  { id: "t-2", label: "2. Бүртгэл, Насны хязгаар ба 1 хүний 1 аккаунт" },
  { id: "t-3", label: "3. Онооны шинж чанар, Хаалт ба Татвар" },
  { id: "t-4", label: "4. Шударга оролцоо, Trust Score ба Хориглох үйлдэл" },
  { id: "t-5", label: "5. Гадны Offerwall ба Буцаалт (Chargeback)" },
  { id: "t-6", label: "6. Шагнал татах, Тоглоомын бүс ба Банкны шимтгэл" },
  { id: "t-7", label: "7. Захиалагчийн журам, AI хяналт, Буцаалт ба e-Баримт" },
  { id: "t-8", label: "8. Барааны тэмдэг ба Гуравдагч тал" },
  { id: "t-9", label: "9. Хариуцлагын хязгаарлалт ба Давагдашгүй хүчин зүйл" },
  { id: "t-10", label: "10. Өөрчлөлт ба Маргаан шийдвэрлэх журам" },
];

export default function TermsPage() {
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
          href="/privacy"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-text hover:underline"
        >
          Нууцлалын бодлого үзэх
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {/* Quick Summary Trio */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="ink-card p-4 space-y-1.5">
          <CheckCircle2 className="h-4 w-4 text-good" aria-hidden="true" />
          <p className="text-xs font-bold text-text">
            100% Үнэгүй · Луйвар биш
          </p>
          <p className="text-[11px] text-text-muted leading-relaxed">
            Гишүүдээс мөнгө байршуулах, урьдчилгаа шилжүүлэхийг хэзээ ч
            шаардахгүй.
          </p>
        </div>
        <div className="ink-card p-4 space-y-1.5">
          <UserCheck
            className="h-4 w-4 text-accent-text"
            aria-hidden="true"
          />
          <p className="text-xs font-bold text-text">1 хүн = 1 бүртгэл</p>
          <p className="text-[11px] text-text-muted leading-relaxed">
            Олон бүртгэл, VPN, автомат скрипт ашиглахыг хатуу хориглоно.
          </p>
        </div>
        <div className="ink-card p-4 space-y-1.5">
          <ShieldAlert className="h-4 w-4 text-gold" aria-hidden="true" />
          <p className="text-xs font-bold text-text">Бүс ба ID хариуцлага</p>
          <p className="text-[11px] text-text-muted leading-relaxed">
            Буруу ID болон хориотой бүс сонгосон дижитал цэнэглэлт буцаагдахгүй.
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
            Үйлчилгээний нөхцөл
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

        <section id="t-1" className="scroll-mt-24 space-y-3">
          <h2 className="text-base font-bold text-text">
            1. Ерөнхий нөхцөл, Хамрах хүрээ ба Оператор
          </h2>
          <p className="text-text-muted">
            Та <strong className="text-text">{SITE_NAME} Quest</strong> (
            <span className="font-mono">{SITE_DOMAIN}</span>) вэбсайт болон
            холбогдох <span className="font-mono">candyxen.com</span> нэвтрэлт,
            чиглүүлэгч хуудсанд хандаж бүртгэл үүсгэснээр энэхүү Үйлчилгээний
            нөхцөл болон{" "}
            <Link
              href="/privacy"
              className="text-accent-text hover:underline font-medium"
            >
              Нууцлалын бодлогыг
            </Link>{" "}
            хүлээн зөвшөөрсөнд тооцогдоно.{" "}
            <span className="font-mono">recharge.candyxen.com</span> зэрэг бие
            даасан шууд худалдан авалтын үйлчилгээ нь тусдаа нэмэлт нөхцөлөөр
            зохицуулагдаж болно. Платформ нь Монгол Улсын{" "}
            <strong className="text-text">Иргэний хууль</strong>-д заасны
            дагуу цахим судалгаа, урамшууллын үйлчилгээ эрхэлдэг бөгөөд{" "}
            <strong className="text-text">
              банк/санхүүгийн байгууллага, мөрийтэй тоглоом, сугалаа, хөрөнгө
              оруулалтын схем эсвэл ажил олгогч ОГТ БИШ
            </strong>
            . Хэрэглэгчээс оролцооны төлбөр, барьцаа мөнгө хэзээ ч нэхэхгүй.
          </p>
          <div className="rounded-xl border border-border bg-surface-2 p-4 text-xs text-text-muted space-y-1">
            <p className="font-semibold text-text">
              Үйлчилгээ үзүүлэгч / Операторын мэдээлэл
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

        <section id="t-2" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            2. Бүртгэл, Насны хязгаар ба 1 хүний 1 аккаунт
          </h2>
          <ul className="list-disc pl-5 space-y-1.5 text-text-muted">
            <li>
              Платформыг зөвхөн 13 ба түүнээс дээш насны хэрэглэгч ашиглах
              боломжтой. 13–17 насны хүүхэд зөвхөн эцэг, эх эсвэл хууль ёсны
              асран хамгаалагчийн зөвшөөрлөөр бүртгүүлж, шагнал татна.{" "}
              <strong className="text-text">
                13–17 насны бүртгэлд гадны Offerwall (TimeWall, CPX Research)
                автоматаар хязгаарлагдаж нуугдана.
              </strong>
            </li>
            <li>
              <strong className="text-text">Заавал бөглөх мэдээлэл:</strong>{" "}
              Бүртгэл идэвхжүүлж даалгавар биелүүлэхэд 8 оронтой Монгол утасны
              дугаар, насны бүлэг, ажил/суралцах төлөв болон байршлын ангиллыг
              үнэн зөв бөглөх шаардлагатай. Демографик мэдээллийг{" "}
              <strong className="text-text">30 хоногт 1 удаа</strong> өөрчлөх
              хязгаарлалттай.
            </li>
            <li>
              <strong className="text-text">1 хүн = 1 бүртгэл:</strong> Нэг
              хэрэглэгч зөвхөн 1 давтагдашгүй и-мэйл, 1 утасны дугаар, 1 банкны
              данс (IBAN), 1 тоглоомын ID болон 1 төхөөрөмжийн бүртгэл
              эзэмшинэ. Өөрийн хүсэлтээр бүртгэлээ устгасны дараа урамшуулал
              давтан авах зорилгоор тухайн и-мэйл болон утасны дугаараар{" "}
              <strong className="text-text">дахин бүртгүүлэх боломжгүй</strong>{" "}
              (нэг чиглэлт SHA-256 хаш хэлбэрээр хамгаалагдана).
            </li>
            <li>
              Олон бүртгэл нээх, өөрийн урилгын кодоор өөрийгөө урих (Self-referral),
              эсвэл VPN/Proxy/эмулятор ашиглаж байршлаа хуурамчаар өөрчлөх нь
              гэрээний ноцтой зөрчил бөгөөд бүртгэлийг хүчингүй болгох үндэслэл
              болно.
            </li>
          </ul>
        </section>

        <section id="t-3" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            3. Онооны шинж чанар, Хаалт ба Татвар
          </h2>
          <ul className="list-disc pl-5 space-y-1.5 text-text-muted">
            <li>
              Систем дэх оноо нь зөвхөн платформын дотоод урамшууллын нэгж
              бөгөөд бэлэн мөнгө, цахим мөнгө буюу үнэт цаас биш. Тогтмол жишиг
              ханш нь{" "}
              <strong className="text-text">{POINTS_PER_MNT} оноо = 1 ₮</strong>{" "}
              бөгөөд зөвхөн баталгаажсан таталтын босгод хүрч шалгагдсаны дараа
              сонгосон тоглоом эсвэл мөнгөн дүнд хөрвөнө. Тоглоомын
              бүтээгдэхүүний олон улсын бөөний үнийн өөрчлөлтөөс шалтгаалан
              каталог дахь онооны үнэ урьдчилан шинэчлэгдэж болно (таталт хийж
              баталгаажсан захиалгад нөлөөлөхгүй).
            </li>
            <li>
              <strong className="text-text">
                Бүрмөсөн хаагдсан бүртгэлийн оноо:
              </strong>{" "}
              Залилан, олон бүртгэл, бот/скрипт ашигласан эсвэл энэхүү нөхцөлийг
              ноцтой зөрчсөнөөс болж бүрмөсөн хаагдсан (
              <code className="font-mono text-xs">banned</code>) бүртгэл дээрх
              ашиглагдаагүй оноо автоматаар хүчингүй болж, бэлэн мөнгө болон
              шагнал болгон татах, нөхөн төлбөр шаардах эрхгүй.
            </li>
            <li>
              <strong className="text-text">
                Хувь хүний орлогын албан татвар (ХХОАТ):
              </strong>{" "}
              Бэлэн мөнгөөр таталт хийсэн (5,000–50,000 ₮) хэрэглэгч Монгол
              Улсын татварын хууль тогтоомжийн дагуу өөрт ногдох аливаа
              татварын тайлагнал, төлбөрийн үүргийг бие даан хариуцна.
            </li>
          </ul>
        </section>

        <section id="t-4" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            4. Шударга оролцоо, Trust Score ба Хориглох үйлдэл
          </h2>
          <ul className="list-disc pl-5 space-y-1.5 text-text-muted">
            <li>
              <strong className="text-text">2 удаагийн анхааруулга:</strong>{" "}
              Судалгааны хариултыг бодит байдал, уялдаа болон анхаарал шалгах
              урхи асуултаар сервер дээр автомат AI чанарын шалгалтын системээр
              хянадаг. Асуулттай уялдахгүй хариулт бичих эсвэл халтуурдах
              оролдлого илэрвэл систем эхлээд{" "}
              <strong className="text-text">2 удаа анхааруулга</strong> өгч
              засах боломж олгоно. Анхааруулгыг үл хэрэгсэн үргэлжлүүлсэн
              тохиолдолд тухайн судалгааны оноо автоматаар хүчингүй болно.
            </li>
            <li>
              <strong className="text-text">Trust Score хязгаарлалт:</strong>{" "}
              Давтан чанаргүй хариулт, татгалзагдсан нотлох баримт эсвэл сэжигтэй
              үйлдэл нь таны Trust Score-ийг бууруулна.{" "}
              <strong className="text-text">Trust Score 60-аас доош</strong>{" "}
              буурсан тохиолдолд шинэ даалгавар биелүүлэх болон шагнал татах эрх
              түр хязгаарлагдана (хяналт эсвэл чанартай оролцоогоор сэргээнэ).
            </li>
            <li>
              <strong className="text-text">Хуурамч гомдлын торгууль:</strong>{" "}
              Тусламжийн хүсэлтэд (Support Ticket) зориуд хуурамч төлбөр,
              баримт, гомдол илгээсэн тохиолдолд{" "}
              <strong className="text-text">зэрэглэлийн оноо -40 хасах</strong>{" "}
              болон давтагдвал бүртгэл түр/бүрмөсөн хаах арга хэмжээ авна.
            </li>
          </ul>
        </section>

        <section id="t-5" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            5. Гадны Offerwall ба Буцаалт (Chargeback)
          </h2>
          <p className="text-text-muted">
            TimeWall болон CPX Research зэрэг гадны Offerwall сүлжээний даалгаврын
            бүртгэл нь 24–48 цаг хүртэл хүлээгдэж орж болно. Зөвхөн тухайн
            сүлжээ албан ёсны Postback илгээмэгц оноо автоматаар олгогдоно.
            Гадны захиалагч эсвэл сүлжээ залилангийн улмаас хариултыг буцаасан
            (Chargeback) тохиолдолд олгогдсон оноог эргүүлэн суутгах эрхтэй.
          </p>
        </section>

        <section id="t-6" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            6. Шагнал татах, Тоглоомын бүс ба Банкны шимтгэл
          </h2>
          <ul className="list-disc pl-5 space-y-1.5 text-text-muted">
            <li>
              <strong className="text-text">MLBB ба PUBG Mobile:</strong>{" "}
              Олон улсын автомат цэнэглэлт (1–5 мин) тул MLBB нь Индонез (ID),
              Малайз (MY), Филиппин (PH), Орос (RU), Сингапур (SG) бүсийн хаягт
              орохгүй. PUBG Mobile Global UC нь Хятад, Япон, Солонгос, Тайвань,
              Вьетнам бүсэд орохгүй.
            </li>
            <li>
              <strong className="text-text">
                Free Fire, Genshin Impact ба Valorant:
              </strong>{" "}
              Free Fire (автомат 1–5 мин) нь зөвхөн{" "}
              <strong className="text-text">Global</strong> бүсийн Player ID
              дээр орно. Genshin Impact (автомат 1–5 мин) нь{" "}
              <strong className="text-text">Хятад (CN) серверээс бусад</strong>{" "}
              бүх бүсийн UID ба серверт (Asia/EU/NA) орно. Valorant (5 EUR Riot
              код / ~475 VP) нь <strong className="text-text">EU/Global</strong>{" "}
              Riot бүсэд идэвхжих дижитал ПИН код бөгөөд нэгэнт олгогдсоны дараа
              буцаах боломжгүй.
            </li>
            <li>
              <strong className="text-text">Roblox Plus Send:</strong> 16+
              настай хэрэглэгч Age Check, 16-аас доош настай бол Parent Account
              холбон 7 хоногийн дотор Approve хийсэн байх үүрэгтэй.
            </li>
            <li>
              <strong className="text-text">
                Төлөвийн ялгаа (<code className="font-mono text-xs">pending</code>{" "}
                vs <code className="font-mono text-xs">processing</code>):
              </strong>{" "}
              <code className="font-mono text-xs">pending</code> төлөвт буй
              хүсэлтийг хэрэглэгч{" "}
              <Link
                href="/wallet"
                className="text-accent-text hover:underline font-medium"
              >
                Хэтэвч
              </Link>{" "}
              хэсгээс цуцалж оноогоо 100% буцаан авах боломжтой. Автомат
              цэнэглэлт{" "}
              <code className="font-mono text-xs">processing</code> төлөвт
              ормогц цуцлах боломжгүй бөгөөд түнш суваг дээр алдаа гарвал оноо
              автоматаар 100% буцаж орно.
            </li>
            <li>
              <strong className="text-text">Банкны шимтгэл:</strong> Хаан Банк
              болон бусад арилжааны банкны хадгалсан данс руу шилжүүлэхэд банк
              хоорондын гүйлгээний{" "}
              <strong className="text-text">50–200 ₮</strong> шимтгэл дүнгээс
              хасагдана.
            </li>
            <li>
              <strong className="text-text">Буцаах боломжгүй нөхцөл:</strong>{" "}
              Хэрэглэгч ID, сервер, бүс, эсвэл дансны дугаараа буруу оруулсны
              улмаас шилжсэн дижитал цэнэглэлт, олгогдсон код болон амжилттай
              гүйлгээг буцаах боломжгүй.
            </li>
          </ul>
        </section>

        <section id="t-7" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            7. Захиалагчийн журам, AI хяналт, Буцаалт ба e-Баримт
          </h2>
          <p className="text-text-muted">
            Захиалагч нь судалгаа, сошиал даалгавар эсвэл спонсор баннераа{" "}
            <Link
              href="/advertise"
              className="text-accent-text hover:underline font-medium"
            >
              Захиалга өгөх
            </Link>{" "}
            хэсгээр бүрэн автоматаар илгээнэ. Бүх захиалга Монгол Улсын{" "}
            <strong className="text-text">Зар сурталчилгааны тухай хууль</strong>{" "}
            болон Хүний хувийн мэдээлэл хамгаалах хуульд нийцсэн байх ёстой ба
            автомат AI модератор хувийн мэдээлэл (РД, нууц үг, карт, OTP) болон
            хууль бус уриалгыг автоматаар хориглоно. QPay-ээр төлөгдсөн
            захиалгад Монгол Улсын Татварын хуулийн дагуу Хувь хүн болон
            Байгууллага (ААН регистр) хэлбэрээр цахим{" "}
            <strong className="text-text">e-Баримт</strong> үүсгэх боломжтой.
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-text-muted">
            <li>
              <strong className="text-text">
                Буцаагдах үлдэгдэл квотын тооцоолол:
              </strong>{" "}
              Шалгагдаж буй гүйцэтгэлийг хамгаалах үүднээс үлдэгдэл квотыг{" "}
              <code className="font-mono text-xs">
                нийт квот − (дууссан + шалгагдаж буй pending)
              </code>{" "}
              гэж тооцож хувь тэнцүүлэн (pro-rata) буцаана.
            </li>
            <li>
              <strong className="text-text">
                Төлбөрийн хэлбэрээс хамаарсан буцаалт:
              </strong>{" "}
              Оноогоор төлсөн (<code className="font-mono text-xs">points_instant</code>)
              захиалгыг <strong className="text-text">зөвхөн оноогоор</strong>{" "}
              шууд буцаана. Зөвхөн QPay-ээр мөнгө төлсөн захиалгад оноогоор
              шууд буцаах эсвэл{" "}
              <strong className="text-text">
                анх төлбөр хийсэн эх банкны данс руу
              </strong>{" "}
              буцаах (орлогын хуулга болон QPay гүйлгээгээр тулган) сонголт
              үйлчилнэ.
            </li>
            <li>
              <strong className="text-text">Спонсор баннер:</strong> Дараалалд
              хүлээгдэж буй (
              <code className="font-mono text-xs">paid_pending_review</code>)
              баннерыг нийтлэгдэхээс өмнө цуцалбал 100%, нийтлэгдсэн (
              <code className="font-mono text-xs">live</code>) баннерыг
              дуусахаас өмнө зогсоовол үлдсэн хугацаанд ногдох дүнг хувь
              тэнцүүлэн (pro-rata) буцаана; хугацаа дууссан баннер буцаагдахгүй.
            </li>
          </ul>
          <p className="text-text-muted">
            Хэрэв тухайн төлбөр дээр{" "}
            <strong className="text-text">e-Баримт</strong> хэвлэгдсэн бол
            мөнгөн буцаалт хийхийн өмнө анхны e-Баримтыг цуцалж (ААН бол хүлээн
            авагч тал баталгаажуулж), гүйцэтгэсэн дүнгээр шинээр олгоно.
            Дэлгэрэнгүйг{" "}
            <Link
              href="/refund-policy"
              className="text-accent-text hover:underline font-medium"
            >
              Буцаалтын бодлого
            </Link>{" "}
            хуудаснаас үзнэ үү.
          </p>
        </section>

        <section id="t-8" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            8. Барааны тэмдэг ба Гуравдагч тал
          </h2>
          <p className="text-text-muted">
            Roblox, Mobile Legends: Bang Bang (Moonton), PUBG Mobile (Krafton),
            Free Fire (Garena), Genshin Impact (HoYoverse), Valorant (Riot Games)
            болон QPay зэрэг нэршил, барааны тэмдгүүд нь тус тусын
            хууль ёсны эзэмшигчдийн өмч бөгөөд {SITE_NAME} Quest нь эдгээр
            компаниудын албан ёсны салбар бус, бие даасан урамшууллын платформ
            юм.
          </p>
        </section>

        <section id="t-9" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            9. Хариуцлагын хязгаарлалт ба Давагдашгүй хүчин зүйл
          </h2>
          <p className="text-text-muted">
            Гадны Offerwall, тоглоом хөгжүүлэгчийн серверийн саатал, интернэт
            болон банкны сүлжээний тасалдал, мөн давагдашгүй хүчин зүйлийн
            (Force Majeure) улмаас үүссэн түр сааталд Платформ санхүүгийн
            хохирол хариуцахгүй бөгөөд систем хэвийн болмогц захиалгыг
            гүйцэтгэнэ. Хэрэглэгчийн өөрийн нууц үг алдсан эсвэл буруу ID
            оруулсны хариуцлагыг хэрэглэгч өөрөө хүлээнэ.
          </p>
        </section>

        <section id="t-10" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            10. Өөрчлөлт ба Маргаан шийдвэрлэх журам
          </h2>
          <p className="text-text-muted">
            Платформ нь энэхүү нөхцөлийг шинэчлэх эрхтэй бөгөөд шинэчилсэн
            огноог энэ хуудсанд мэдээлнэ. Энэхүү нөхцөл болон үйлчилгээтэй
            холбоотой маргааныг юуны түрүүнд эвийн журмаар{" "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-mono text-accent-text hover:underline"
            >
              {SUPPORT_EMAIL}
            </a>{" "}
            хаягаар харилцан тохиролцож шийдвэрлэх ба шийдвэрлэх боломжгүй бол
            Монгол Улсын хууль тогтоомжийн дагуу харьяалагдах шүүхээр
            шийдвэрлүүлнэ.
          </p>
        </section>
      </article>
    </div>
  );
}
