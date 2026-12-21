# Daalgavar — Монголын Даалгавар ба Судалгааны Урамшууллын Платформ (MVP)

Хамгийн бага зардлаар (`0 ₮` сервер + `0 ₮` өгөгдлийн сан) ажиллуулах зориулалттай Next.js (App Router) + Tailwind CSS + Supabase бүтэц.

## Онцлогууд
- **Систем / Гэрэлтэй / Харанхуй + Өөрийн өнгөний сонголт:** Хэрэглэгч дээд цэснээс 3 горимын аль нэгийг сонгож, 6 бэлэн өнгө эсвэл дурын Hex өнгөөр сайтын үндсэн өнгийг шууд солих боломжтой (`localStorage`-д хадгалагдана, FOUC байхгүй).
- **Халтуурдалтаас хамгаалсан 7 давхар судалгааны систем:** Нэг дэлгэцэнд 1 асуулт, 4 секундийн унших түгжээ, санамсаргүй сонголтын дараалал, нууц бот урхи (Honeypot), анхаарал шалгах асуулт, Copy-Paste ба таб солилтын хяналт, төхөөрөмжийн давхардал (`SHA-256`), мөн `/api/verify-survey` ба `/api/verify-text` серверийн аудит.
- **Сошиал баталгаажуулалтын 3 хамгаалалт:** Ижил зураг дахин илгээхийг блоклох (`SHA-256 Image Hash`), Gemini Vision-ээр `Following / Дагасан` төлөвийг унших (`/api/verify-proof`), Telegram сувгийг Bot API-аар 100% автомат шалгах (`/api/verify-telegram`).
- **Offerwall интеграци:** TimeWall (`SHA-256`) болон CPX Research (`MD5`) Postback хүлээн авах бэлэн API замтай.
- **Шагнал олгох систем:** Roblox (Gamepass болон 30% шимтгэлгүй PIN код), Mobile Legends алмаз, MonPay/Банкны данс.
- **Урилгын систем (5% Referral):** Урьсан найзынхаа даалгавар, судалгаа, Offerwall-оос олсон оноо бүрээс 5%-ийг насан туршдаа нэмэлтээр авна.
- **Захиалагчийн хуудас (`/advertise`) & Шилдэг 10 (`/leaderboard`):** Үнийн тооцоолууртай захиалгын форм, 7 хоногийн тасралтгүй ирцийн урамшуулал (`+150 оноо`), шилдэг 10 гишүүн, Промо код, PWA суулгагч (`manifest.webmanifest`), болон Спонсор баннер.
- **Админ самбар (`/admin`):** Зөвхөн Админ эрхтэй хэрэглэгчид нээлттэй (RBAC), скрийншот/сэжигтэй оролдлого хянах, шагнал олгох (Telegram мэдэгдэлтэй), Судалгааны асуулт угсрах, Excel/CSV тайлан татах, Спонсор баннер болон Промо код удирдах.
- **Аюулгүй байдлын давхаргууд:** Strict HTTP Security Headers (CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`), `timingSafeEqual` гарын үсэг шалгалт, CSRF (Same-Origin), Per-IP Rate Limiting, Postback IP зөвшөөрлийн жагсаалт, Turnstile (`/api/verify-turnstile`), болон Supabase `SECURITY DEFINER` RPC эрхийн хязгаарлалт (`service_role` түгжээ).

## Компьютер дээр ажиллуулах (Local Preview)
```bash
npm install
npm run dev
```
Дараа нь хөтөч дээр `http://localhost:3000` хаягаар орно. Ямар ч нууц түлхүүргүйгээр Demo горимд бүрэн ажиллана.

## Бодит ашиглалтад бэлтгэх 5 алхам (Production — 0 ₮)
1. **Supabase:** [supabase.com](https://supabase.com) дээр шинэ төсөл үүсгээд `supabase/schema.sql` файлыг `SQL Editor` дотор ажиллуулна. Authentication -> Providers дотроос **Google**-ийг асаана.
2. **Орчны хувьсагч (`.env.local`):** `.env.example` файлыг `.env.local` нэрээр хуулж Supabase-ийн түлхүүрүүдээ хийнэ.
3. **Vercel дээр цацах:** GitHub-даа хадгалаад [vercel.com](https://vercel.com) дээр **Import Project** дарж, `.env.local` доторх хувьсагчуудаа оруулна.
4. **Cloudflare Anti-Bot:** Домэйноо Cloudflare руу холбоод WAF дээр `Country ne MN` (API зам бус хуудсуудад) шүүлтүүр тавина.
5. **TimeWall & CPX Research:**
   - Онооны ханш: `$1 = 20000` гэж тохируулна.
   - TimeWall Postback URL: `https://таны-домэйн/api/postback/timewall`
   - CPX Postback URL: `https://таны-домэйн/api/postback/cpx?trans_id={trans_id}&user_id={ext_user_id}&amount_usd={amount_usd}&status={status}&hash={secure_hash}`
