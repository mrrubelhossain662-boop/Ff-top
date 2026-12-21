# Google লগইন সেটআপ (BD Rubel Topup)

কোড তৈরি: Google Identity Services দিয়ে লগইন/রেজিস্টার, সার্ভারে token যাচাই,
প্রোফাইল (নাম/ইমেইল/ছবি/Support PIN), ৩০ দিনের session cookie, ওয়ালেট ব্যালেন্স,
অর্ডার/কোড/ট্রানজেকশন ইউজারের অ্যাকাউন্টে সেভ থাকে। **Client Secret লাগে না।**

## ১) Google Cloud Console-এ Client ID বানান (একবার, ফ্রি)
1. https://console.cloud.google.com → নতুন Project বানান (নাম: BD Rubel Topup)।
2. **APIs & Services → OAuth consent screen** → External → অ্যাপের নাম
   `BD Rubel Topup`, নিজের ইমেইল দিয়ে Save করুন। (Publish করে দিন, নাহলে
   শুধু test user-রা লগইন করতে পারবে।)
3. **APIs & Services → Credentials → Create Credentials → OAuth client ID**
   → Application type: **Web application**।
4. **Authorized JavaScript origins**-এ যোগ করুন:
   - `https://bdrubeltopup.cyou`
   - (www ব্যবহার হলে) `https://www.bdrubeltopup.cyou`
   - টেস্টের জন্য চাইলে `http://localhost:3000`
   Redirect URI লাগবে না।
5. তৈরি হওয়া **Client ID** কপি করুন (`...apps.googleusercontent.com`)।
   এটা public তথ্য, গোপন নয়।

## ২) Render-এ Environment বসান
Render Dashboard → সার্ভিস → **Environment** → যোগ করুন:

| Key | Value |
|---|---|
| `GOOGLE_CLIENT_ID` | উপরের Client ID |
| `SESSION_SECRET` | নিজে বানানো লম্বা random লেখা (৩২+ অক্ষর)। **কারো সাথে/চ্যাটে শেয়ার করবেন না।** এটা দিলে ইউজার ডাটা GitHub storage-এ encrypted সেভ হয়, সার্ভার restart হলেও প্রোফাইল/ওয়ালেট/অর্ডার থাকে। |

তারপর **Manual Deploy → Deploy latest commit** (নতুন কোড push করার পর)।

## ৩) টেস্ট
1. সাইটে Login পেজে অফিসিয়াল Google বাটন আসবে → ক্লিক → অ্যাকাউন্ট বেছে নিন।
2. My Account-এ নাম/ইমেইল/ছবি/Support PIN দেখাবে, পেজ refresh করলেও লগইন থাকবে।
3. Logout করে আবার লগইন করে দেখুন একই অ্যাকাউন্ট ফিরে আসে কিনা।

## নোট
- `GOOGLE_CLIENT_ID` না বসালে লগইন পেজে "সেটআপ বাকি" লেখা দেখাবে, বাকি সাইট চলবে।
- Wallet Pay অর্ডারে ব্যালেন্স কেটে অর্ডার Pending সেভ হয়; Instant Pay অর্ডারও
  Pending সেভ হয় (পেমেন্ট গেটওয়ে এখনো যুক্ত নয় — Add Money আগের মতোই বাকি)।
- ইউজার ডাটা: সার্ভারের `data/users.json`; GitHub storage চালু থাকলে
  `ffx-data/users.enc.json`-এ encrypted কপি (পাবলিক repo-তেও নিরাপদ)।
