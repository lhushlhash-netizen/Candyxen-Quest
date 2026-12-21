# Daalgavar (`quest.candyxen.mn`) — 0 ₮ Зардлаар Асаах Заавар (Анхан шатны хүнд зориулсан)

Таны вэб сайт код, аюулгүй байдал, өгөгдлийн сан болон бүртгэлийн системтэйгээ бүрэн бэлэн болсон. Одоо интернетэд асаахад **0 ₮-ийн үнэгүй багцуудаар** дараах 5 алхмыг дагаарай.

---

## Алхам 1. Supabase (Үнэгүй өгөгдлийн сан ба Бүртгэл — 0 ₮)
1. [supabase.com](https://supabase.com) руу орж **Start your project** дарж GitHub эсвэл Google-ээр бүртгүүлнэ.
2. **New project** дарж төслийн нэр (`daalgavar`), Database password (хадгалж аваарай), Region (`Singapore` эсвэл `Tokyo` хамгийн хурдан) сонгоод үүсгэнэ.
3. Зүүн цэснээс **SQL Editor** → **New query** руу орж, манай төсөл доторх `supabase/schema.sql` файлын бүх кодыг хуулаад **Run** дарна.
4. Зүүн цэснээс **Authentication → Providers → Google** руу орж, Google OAuth-г асааж болно (хэрэв и-мэйл/нууц үгээр шууд бүртгүүлүүлье гэвэл **Email** аль хэдийн асаалттай байгаа; тест хийхэд амар болгох бол *Confirm email*-ийг түр унтрааж болно).
5. **Authentication → URL Configuration** дотор `Redirect URLs` хэсэгт:
   - `https://quest.candyxen.mn/auth/callback`
   - `http://localhost:3000/auth/callback`
   хоёрыг нэмж хадгална.
6. **Project Settings → API** хэсгээс дараах 3 түлхүүрийг хуулж хадгална:
   - `Project URL` (`NEXT_PUBLIC_SUPABASE_URL`)
   - `anon public` (`NEXT_PUBLIC_SUPABASE_ANON_KEY`)
   - `service_role` (`SUPABASE_SERVICE_ROLE_KEY`) — **үүнийг хэзээ ч ил тавьж болохгүй!**

---

## Алхам 2. GitHub руу Кодоо Оруулах (Код мэдэхгүй хүнд хамгийн амар арга — 0 ₮)
Та терминал дээр Git команд цээжлэх шаардлагагүй:
1. [github.com](https://github.com) дээр үнэгүй бүртгэл үүсгэнэ.
2. [desktop.github.com](https://desktop.github.com) апп-ийг татаж суулгаад нэвтэрнэ.
3. **File → Add Local Repository** дарж `daalgavar-app` хавтсыг сонгоод, **Publish repository** товч дарна (`Keep this code private` чагтыг **заавал асаана**!).
   - `.gitignore` автоматаар `.env.local`-ийг нууж үлдээдэг тул таны нууц түлхүүр GitHub руу орохгүй.

---

## Алхам 3. Vercel дээр Вэбээ Асаах (0 ₮ Hosting)
1. [vercel.com](https://vercel.com) руу орж **Continue with GitHub**-аар нэвтэрнэ.
2. **Add New → Project** дарж GitHub дээрх `daalgavar-app` төслөө сонгоод **Import** дарна.
3. **Environment Variables** хэсэгт дараах хувьсагчуудыг оруулаад **Deploy** дарна:

| Нэр (Key) | Утга (Value) | Тайлбар |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase-ийн Project URL | Өгөгдлийн сан |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase `anon` түлхүүр | Хэрэглэгчийн хандалт |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase `service_role` түлхүүр | Серверийн оноо олголт |
| `ADMIN_ACCESS_KEY` | Таны хүссэн хүчтэй нууц үг | `/admin` руу зөвхөн та нэвтрэх түлхүүр |
| `ADMIN_SESSION_SECRET` | 64 тэмдэгттэй санамсаргүй үсэг/тоо | Cookie гарын үсэг |
| `OFFERWALL_POINTS_PER_USD` | `20000` | `$1 = 20,000 оноо` |
| `TRUST_CLOUDFLARE_HEADERS` | `true` | Cloudflare холбосны дараа асаана |

---

## Алхам 4. `quest.candyxen.mn` Домэйн ба Cloudflare Хамгаалалт (0 ₮)
1. Vercel төслийн **Settings → Domains** руу орж `quest.candyxen.mn` гэж нэмнэ. Vercel танд `CNAME` бичлэг (`cname.vercel-dns.com`) өгнө.
2. Cloudflare (эсвэл домэйн бүртгэгч) дээрээ DNS хэсэгт `quest` нэртэй **CNAME** → `cname.vercel-dns.com` нэмнэ.
3. Cloudflare → **Security → WAF → Custom Rules** дээр:
   - Нөхцөл: `(ip.src.country ne "MN" and not starts_with(http.request.uri.path, "/api/postback"))`
   - Үйлдэл: `Managed Challenge` эсвэл `Block` — гадаад бот ба хуурамч судалгаа бөглөгчдийг шууд хаана.

---

## Алхам 5. TimeWall, CPX Research, Telegram & AI Түлхүүрүүд (Дараа нь нэмэх)
Вэб ассаны дараа Vercel-ийн **Environment Variables** дээр нэмээд **Redeploy** хийнэ:
- **TimeWall (`timewall.io`)**: `NEXT_PUBLIC_TIMEWALL_OID`, `TIMEWALL_SECRET_KEY`, Postback URL: `https://quest.candyxen.mn/api/postback/timewall`
- **CPX Research (`publisher.cpx-research.com`)**: `NEXT_PUBLIC_CPX_APP_ID`, `CPX_SECURE_HASH`, Postback URL: `https://quest.candyxen.mn/api/postback/cpx?trans_id={trans_id}&user_id={ext_user_id}&amount_usd={amount_usd}&status={status}&hash={secure_hash}`
- **Telegram Bot (`@BotFather`)**: `TELEGRAM_BOT_TOKEN`, `ADMIN_TELEGRAM_CHAT_ID` (Шагнал татах бүрт таны утас руу мэдэгдэл ирнэ)
- **Gemini AI (`aistudio.google.com`)**: `GEMINI_API_KEY` (Судалгааны текст ба сошиал скрийншотыг автоматаар шалгана)
