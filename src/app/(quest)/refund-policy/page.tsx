import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileText,
  Landmark,
  Receipt,
  RefreshCcw,
} from "lucide-react";
import { CandyxenMark } from "@/components/brand/CandyxenMark";
import {
  OPERATOR_ADDRESS,
  OPERATOR_LEGAL_NAME,
  OPERATOR_REG_NO,
  SITE_DOMAIN,
  SITE_NAME,
  SUPPORT_EMAIL,
} from "@/lib/config";

export const metadata: Metadata = {
  title: `Буцаалт ба e-Баримтын бодлого — ${SITE_NAME} Quest`,
  description: `${SITE_NAME} (${SITE_DOMAIN}) платформын шагнал таталт, захиалгын үлдэгдэл квотын pro-rata буцаалт болон e-Баримт 3.0 цуцлах журам.`,
};

const LAST_UPDATED = "2026-12-20";

const TOC_ITEMS = [
  { id: "r-1", label: "1. Гишүүдийн шагнал таталтын буцаалт" },
  { id: "r-2", label: "2. Захиалагчийн үлдэгдэл квотын буцаалт (Pro-Rata)" },
  { id: "r-3", label: "3. e-Баримт гаргасны дараа буцаалт хийгдвэл яах вэ?" },
  { id: "r-4", label: "4. Буцаалт хүсэх дараалал ба Хугацаа" },
];

export default function RefundPolicyPage() {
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
        <div className="flex items-center gap-4">
          <Link
            href="/terms"
            className="inline-flex items-center gap-1 text-xs font-semibold text-accent-text hover:underline"
          >
            Үйлчилгээний нөхцөл
          </Link>
          <Link
            href="/faq#support"
            className="inline-flex items-center gap-1 text-xs font-semibold text-accent-text hover:underline"
          >
            Тусламж
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Quick Overview Trio */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="ink-card p-4 space-y-1.5">
          <RefreshCcw className="h-4 w-4 text-good" aria-hidden="true" />
          <p className="text-xs font-bold text-text">
            Үлдсэн квот = 100% Pro-Rata
          </p>
          <p className="text-[11px] text-text-muted leading-relaxed">
            Захиалсан оролцогчийн тоо бүрдээгүй бол бөглөгдөөгүй үлдсэн дүн 100%
            буцна.
          </p>
        </div>
        <div className="ink-card p-4 space-y-1.5">
          <Landmark className="h-4 w-4 text-accent-text" aria-hidden="true" />
          <p className="text-xs font-bold text-text">Зөвхөн анх төлсөн данс</p>
          <p className="text-[11px] text-text-muted leading-relaxed">
            Мөнгөн буцаалтыг гуравдагч дансанд бус зөвхөн анх төлбөр хийсэн эх
            данс руу шилжүүлнэ.
          </p>
        </div>
        <div className="ink-card p-4 space-y-1.5">
          <Receipt className="h-4 w-4 text-gold" aria-hidden="true" />
          <p className="text-xs font-bold text-text">e-Баримт 3.0 журам</p>
          <p className="text-[11px] text-text-muted leading-relaxed">
            Буцаалт хийхийн өмнө өмнөх e-Баримтыг цуцалж, гүйцэтгэсэн дүнгээр
            дахин олгоно.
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
            Буцаалт ба e-Баримтын бодлого (Refund Policy)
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

        <section id="r-1" className="scroll-mt-24 space-y-2">
          <h2 className="text-base font-bold text-text">
            1. Гишүүдийн шагнал таталтын буцаалт
          </h2>
          <ul className="list-disc pl-5 space-y-1.5 text-text-muted">
            <li>
              <strong className="text-text">
                Хүлээгдэж буй төлөв (<code className="font-mono text-xs">pending</code>):
              </strong>{" "}
              Roblox Plus Send Robux, банкны шилжүүлэг болон дараалалд байгаа
              таталтын хүсэлт <code className="font-mono text-xs">pending</code>{" "}
              төлөвт байх хугацаанд хэрэглэгч{" "}
              <Link
                href="/wallet"
                className="text-accent-text hover:underline font-medium"
              >
                Хэтэвч
              </Link>{" "}
              хэсгээс цуцалж оноогоо 100% шууд буцаан авах боломжтой.
            </li>
            <li>
              <strong className="text-text">
                Дамжуулж буй төлөв (<code className="font-mono text-xs">processing</code>):
              </strong>{" "}
              MLBB, PUBG Mobile, Free Fire, Genshin Impact болон Valorant-ийн
              автомат цэнэглэлт/код олголт{" "}
              <code className="font-mono text-xs">processing</code> төлөвт
              ормогц хэрэглэгч өөрөө цуцлах боломжгүй. Харин түнш суваг дээр
              алдаа гарч цэнэглэлт бүтэлгүйтвэл зарцуулсан оноо хэрэглэгчийн
              хэтэвчинд <strong className="text-text">автоматаар 100% буцаж орно</strong>.
            </li>
            <li>
              <strong className="text-text">Админ татгалзсан үед:</strong> ID
              олдсонгүй, бүс тохирохгүй эсвэл шилжүүлэх боломжгүй шалтгаанаар
              таталтаас татгалзвал зарцуулсан оноо хэрэглэгчийн дансанд бүрэн
              буцаж орно.
            </li>
            <li>
              <strong className="text-text">Буцаах боломжгүй тохиолдол:</strong>{" "}
              Амжилттай шилжсэн (<code className="font-mono text-xs">paid</code>/
              <code className="font-mono text-xs">completed</code>) Valorant
              дижитал ПИН код, Roblox Robux, тоглоомын цэнэглэлт (MLBB, PUBG,
              Free Fire, Genshin Impact), банкны шилжүүлэг болон хэрэглэгч буруу
              ID/сервер/бүс оруулсны улмаас илгээгдсэн шагналыг буцаах
              боломжгүй.
            </li>
          </ul>
        </section>

        <section id="r-2" className="scroll-mt-24 space-y-2.5">
          <h2 className="text-base font-bold text-text">
            2. Захиалагчийн үлдэгдэл квотын буцаалт (100% Pro-Rata)
          </h2>
          <p className="text-text-muted">
            Байгууллага болон судлаачийн захиалсан судалгаа хаах хугацаандаа
            заасан оролцогчийн тоонд хүрээгүй, эсвэл захиалагч эрт хаасан
            тохиолдолд:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-text-muted">
            <li>
              <strong className="text-text">Буцаагдах дүн (нөөцлөгдсөн pending хасна):</strong>{" "}
              Түрүүлж гүйцэтгэсэн хэрэглэгчийн хөлсийг хамгаалах үүднээс{" "}
              <code className="font-mono text-xs">
                ашиглагдаагүй квот = нийт захиалсан квот − (баталгаажсан гүйцэтгэл + шалгагдаж буй pending оролцогч)
              </code>{" "}
              томьёогоор үлдэгдэл хувь хэмжээгээр (pro-rata) буцаан олгоно (
              <em>
                жишээ нь 50 хүний захиалгаас 25 нь баталгаажсан, 5 нь шалгагдаж
                буй бол үлдсэн 20 хүний дүн = 40% буцна
              </em>
              ).
            </li>
            <li>
              <strong className="text-text">Төлбөрийн хэлбэрээс хамаарсан буцаалт:</strong>
              <ul className="list-circle pl-5 mt-1 space-y-1">
                <li>
                  <em>
                    Оноогоор төлсөн захиалга (
                    <code className="font-mono text-xs">points_instant</code>):
                  </em>{" "}
                  Зөвхөн <strong className="text-text">платформын оноогоор</strong>{" "}
                  0 ₮ шимтгэлтэйгээр шууд буцаана (бэлэн мөнгө рүү хөрвүүлж
                  банкны данс руу шилжүүлэхгүй).
                </li>
                <li>
                  <em>QPay-ээр мөнгө төлсөн захиалга:</em> Захиалагч (1) 0 ₮
                  шимтгэлтэйгээр оноогоор шууд буцаах, эсвэл (2) зөвхөн анх QPay
                  гүйлгээ хийсэн эх банкны данс руу орлогын хуулгаар тулгаж{" "}
                  <strong className="text-text">1–3 ажлын өдөрт</strong>{" "}
                  буцаах (банк хоорондын 50–200 ₮ шимтгэл суутгагдана; гуравдагч
                  дансанд шилжүүлэхгүй) хоёрын аль нэгийг сонгоно.
                </li>
              </ul>
            </li>
            <li>
              <strong className="text-text">Спонсор Баннерын буцаалт:</strong>{" "}
              Дараалалд хүлээгдэж буй (
              <code className="font-mono text-xs">paid_pending_review</code>)
              баннерыг нийтлэгдэхээс өмнө цуцалбал{" "}
              <strong className="text-text">100%</strong> буцаана. Нийтлэгдсэн (
              <code className="font-mono text-xs">live</code>) баннерыг хугацаа
              дуусахаас өмнө зогсоовол{" "}
              <strong className="text-text">
                үлдсэн хугацаанд ногдох дүнг хувь тэнцүүлэн (pro-rata)
              </strong>{" "}
              буцаана (оноогоор төлсөн бол оноогоор, QPay-ээр төлсөн бол
              сонголтоор).
            </li>
            <li>
              <strong className="text-text">Буцаагдахгүй хэсэг:</strong> Аль
              хэдийн амжилттай бөглөгдөж тайланд орсон хариултууд, шалгагдаж буй{" "}
              <code className="font-mono text-xs">pending</code> гүйцэтгэлүүд
              болон хугацаа нь дууссан (
              <code className="font-mono text-xs">completed</code>/expired)
              Спонсор Баннерын төлбөр буцаагдахгүй.
            </li>
          </ul>
        </section>

        <section id="r-3" className="scroll-mt-24 space-y-3">
          <h2 className="text-base font-bold text-text">
            3. e-Баримт гаргасны дараа буцаалт хийгдвэл яах вэ?
          </h2>
          <p className="text-text-muted">
            Монгол Улсын Татварын албаны{" "}
            <strong className="text-text">eBarimt 3.0</strong> систем нь нэгэнт
            бүртгэгдсэн цахим баримтын үнийн дүнг хэсэгчлэн засварлах
            боломжгүй байдаг тул дараах албан ёсны журмаар шийдвэрлэнэ:
          </p>

          <div className="space-y-2.5">
            <div className="rounded-xl border border-border bg-surface-2 p-4 space-y-1">
              <p className="text-xs font-bold text-text flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-good shrink-0" />
                <span>А. Бүрэн буцаалт (0 оролцогч бөглөсөн)</span>
              </p>
              <p className="text-xs text-text-muted leading-relaxed">
                Анх үүсгэсэн e-Баримтыг QPay eBarimt 3.0 API болон{" "}
                <span className="font-mono">ebarimt.mn</span> мерчант самбараар{" "}
                <strong className="text-text">бүрэн цуцалсны (CANCELLED)</strong>{" "}
                дараа төлбөрийг 100% анхны эх данс руу шилжүүлнэ.
              </p>
            </div>

            <div className="rounded-xl border border-border bg-surface-2 p-4 space-y-1">
              <p className="text-xs font-bold text-text flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 text-accent-text shrink-0" />
                <span>Б. Хэсэгчилсэн буцаалт (квотын зарим хэсэг бөглөгдсөн)</span>
              </p>
              <p className="text-xs text-text-muted leading-relaxed">
                Жишээ нь 50 хүний багц авч e-Баримт хэвлүүлсний дараа 30 хүн
                бөглөөд үлдсэн 20 хүний мөнгийг буцаах бол:
                <br />
                1) Санхүүгийн админ анхны нийт дүнтэй e-Баримтыг цуцална{" "}
                <em>
                  (Байгууллагын буюу ААН баримт бол хүлээн авагч тал{" "}
                  <span className="font-mono">ebarimt.mn</span> дээр цуцлалтын
                  хүсэлтийг зөвшөөрөх шаардлагатай)
                </em>
                .
                <br />
                2) QPay eBarimt API нь зөвхөн бүтэн төлбөрийн баримт үүсгэдэг
                тул бодитоор гүйцэтгэсэн 30 хүний дүнгээр шинэ e-Баримтыг
                оператор <span className="font-mono">ebarimt.mn</span> мерчант
                самбараас <strong className="text-text">гараар</strong> дахин
                олгоно.
                <br />
                3) Ашиглагдаагүй 20 хүний дүнг анх төлсөн данс руу буцаан
                шилжүүлнэ.
              </p>
            </div>

            <div className="rounded-xl border border-gold/40 bg-gold/10 p-4 space-y-1">
              <p className="text-xs font-bold text-gold flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>В. Татварын хугацаа хаагдсан эсвэл ААН цуцлалт хийгдээгүй үед</span>
              </p>
              <p className="text-xs text-text-muted leading-relaxed">
                Өмнөх сарын НӨАТ/татварын тайлан аль хэдийн баталгаажсан, эсвэл
                хүлээн авагч ААН <span className="font-mono">ebarimt.mn</span>{" "}
                дээр баримтын цуцлалтыг баталгаажуулаагүй тохиолдолд татварын
                давхардал үүсэх тул мөнгөн буцаалт хийх боломжгүй бөгөөд
                үлдэгдэл дүнг{" "}
                <strong className="text-text">
                  100% платформын онооны кредитээр
                </strong>{" "}
                хэтэвчинд олгож дараагийн судалгаанд ашиглуулах нөхцөлөөр
                шийдвэрлэнэ.
              </p>
            </div>
          </div>

          <p className="text-xs text-text-muted">
            <strong className="text-text">e-Баримт олгох ба дахин харах:</strong>{" "}
            QPay төлбөр баталгаажмагц шууд төлбөрийн цонхноос эсвэл дараа нь
            хүссэн үедээ{" "}
            <Link
              href="/advertise/manage"
              className="text-accent-text hover:underline font-medium"
            >
              Судалгаа удирдах (/advertise/manage)
            </Link>{" "}
            самбараас Хувь хүн (B2C) болон Байгууллага (B2B) e-Баримт 3.0
            үүсгэж, QR код, 33 оронтой ДДТД, сугалааны дугаараа хэзээ ч нээж
            хэвлэх боломжтой. Квот дутуу бөглөгдөх магадлалтай судалгааны хувьд
            хэрэв хэсэгчилсэн буцаалт хийвэл анхны бүтэн дүнтэй e-Баримтыг
            цуцалж, бодит гүйцэтгэсэн дүнгээр шинэ e-Баримтыг{" "}
            <span className="font-mono">ebarimt.mn</span> мерчант самбараас
            дахин олгоно.
          </p>
        </section>

        <section id="r-4" className="scroll-mt-24 space-y-3">
          <h2 className="text-base font-bold text-text">
            4. Буцаалт хүсэх дараалал ба Хугацаа
          </h2>
          <p className="text-text-muted">
            Захиалагч{" "}
            <Link
              href="/advertise/manage"
              className="text-accent-text hover:underline font-medium"
            >
              Судалгаа удирдах
            </Link>{" "}
            самбарын «Хугацаа &amp; Буцаалт» табаар орж шууд буцаалтын хүсэлт
            илгээх эсвэл{" "}
            <Link
              href="/faq#support"
              className="text-accent-text hover:underline font-medium"
            >
              Тусламжийн хүсэлт
            </Link>{" "}
            болон{" "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-mono text-accent-text hover:underline"
            >
              {SUPPORT_EMAIL}
            </a>{" "}
            хаягаар гүйлгээний код (<span className="font-mono">DAAL-...</span>
            )-оо илгээж шийдвэрлүүлнэ.
          </p>
          <div className="rounded-xl border border-border bg-surface-2 p-4 text-xs text-text-muted space-y-1">
            <p className="font-semibold text-text">
              Оператор / Санхүүгийн буцаалт хариуцагч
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
          </div>
        </section>
      </article>
    </div>
  );
}
