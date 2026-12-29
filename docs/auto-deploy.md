# استقرار خودکار روی VPS

با این راه‌اندازی، هر بار که یک tag نسخه (مثل `v12.0.1`) به GitHub push شود:

1. ورک‌فلو `Release` تست‌ها را اجرا می‌کند و GitHub Release را از بخش همان نسخه در `CHANGELOG.md` می‌سازد.
2. اگر متغیر مخزن `AUTO_DEPLOY` برابر `true` باشد، ورک‌فلو `Deploy to VPS` بستهٔ همان tag را روی سرور می‌فرستد و `deploy/vps-update.sh` را اجرا می‌کند.
3. اسکریپت روی سرور: نسخهٔ بسته را با `package.json` تطبیق می‌دهد، تست‌ها را در staging اجرا می‌کند، از دیتابیس‌ها با `tools/backup.mjs` پشتیبان می‌گیرد، کد قبلی را برای بازگشت ذخیره می‌کند، `deploy/install.sh` را اجرا می‌کند و در پایان `/healthz` و `/version` را بررسی می‌کند.
4. اگر بررسی سلامت یا نسخه ناموفق باشد، کد نسخهٔ قبلی به‌صورت خودکار برمی‌گردد و سرویس ری‌استارت می‌شود.

> داده‌های production در `/var/lib/pharmacy-merged` قرار دارند و این فرایند هرگز آن‌ها را پاک یا بازنویسی نمی‌کند؛ فقط پیش از نصب پشتیبان می‌گیرد. اگر نسخهٔ جدید migration دیتابیس داشته باشد، بازگشت کد به‌تنهایی داده را برنمی‌گرداند و باید طبق `docs/vps-guide.html` از پشتیبان استفاده شود.

## پیش‌نیازهای سرور

- سرور طبق `docs/vps-guide.html` نصب شده باشد: Ubuntu، Node.js نسخهٔ ۲۲.۱۳ یا بالاتر، سرویس systemd با نام `pharmacy`، مسیرهای `/opt/pharmacy-merged` و `/var/lib/pharmacy-merged` و فایل `/etc/pharmacy-merged.env`.
- ورود SSH با کاربر `root` (یا کاربری که دسترسی root دارد) و کلید SSH برقرار باشد.
- پورت SSH از GitHub Actions قابل دسترسی باشد. اگر سرور فقط با رمز و از IP خاص کار می‌کند، بهتر است یک کلید مخصوص deploy بسازید و در `~/.ssh/authorized_keys` سرور قرار دهید.

## فعال‌سازی (یک‌بار)

### ۱) ساخت کلید SSH مخصوص GitHub Actions

روی مک خودتان:

```bash
ssh-keygen -t ed25519 -C "github-actions-pharmacy-deploy" -f ~/.ssh/pharmacy_deploy -N ""
ssh-copy-id -i ~/.ssh/pharmacy_deploy.pub root@SERVER_IP
ssh -i ~/.ssh/pharmacy_deploy root@SERVER_IP "echo ok"
```

اگر `ssh-copy-id` ندارید، محتوای `~/.ssh/pharmacy_deploy.pub` را در `/root/.ssh/authorized_keys` سرور اضافه کنید.

### ۲) ثبت Secretها و Variable در GitHub

در صفحهٔ مخزن: `Settings → Secrets and variables → Actions`.

Secrets:
- `VPS_HOST`: آی‌پی یا دامنهٔ سرور
- `VPS_USER`: معمولاً `root`
- `VPS_SSH_KEY`: محتوای کامل فایل خصوصی `~/.ssh/pharmacy_deploy` (شامل خط `BEGIN` و `END`)
- `VPS_KNOWN_HOSTS` (اختیاری ولی توصیه‌شده): خروجی `ssh-keyscan -H SERVER_IP` از مک خودتان
- `VPS_PORT` (اختیاری): اگر پورت SSH غیر از ۲۲ است

Variables:
- `AUTO_DEPLOY`: مقدار `true` برای فعال شدن استقرار خودکار پس از هر Release

در صورت تمایل در `Settings → Environments` یک environment به نام `production` بسازید و روی آن Required reviewers بگذارید تا هر استقرار منتظر تأیید شما بماند.

### ۳) تست دستی

بعد از ثبت Secretها، از تب `Actions` ورک‌فلو `Deploy to VPS` را باز کنید، `Run workflow` بزنید و tag مثلاً `v12.0.0` را وارد کنید.

## استفادهٔ روزمره

روی مک، در پوشهٔ پروژه:

```bash
# ۱) تغییرات را commit کنید و CHANGELOG.md را برای نسخهٔ جدید به‌روز کنید
git add -A
git commit -m "feat: توضیح تغییر"
# ۲) بخش «## [12.0.1] - تاریخ» را در CHANGELOG.md بنویسید و commit کنید
git add CHANGELOG.md
git commit -m "docs: changelog v12.0.1"
# ۳) نسخه را بسازید و push کنید
node tools/release.mjs patch   # یا minor / major / 12.0.1
```

خروجی موفق یعنی tag ساخته و push شده است. بعد در GitHub Actions نتیجهٔ `Release` و سپس `Deploy to VPS` را ببینید. آدرس `https://DOMAIN/version` باید نسخهٔ جدید را نشان دهد.

## بازگشت دستی

اگر لازم شد نسخهٔ قبلی را برگردانید، ورک‌فلو `Deploy to VPS` را با tag نسخهٔ سالم قبلی به‌صورت دستی اجرا کنید (`workflow_dispatch`). پشتیبان‌های کد قبلی در `/var/backups/pharmacy-merged` و پشتیبان‌های دیتابیس در `/var/lib/pharmacy-merged/backups` می‌مانند.

## نکته‌های امنیتی

- کلید خصوصی deploy را فقط در GitHub Secrets نگه دارید؛ در چت، فایل پروژه یا گزارش‌ها قرار ندهید.
- بهتر است کلید deploy فقط برای همین کار باشد و در صورت لو رفتن فوراً حذف/عوض شود.
- اگر سرور دسترسی به GitHub ندارد، این روش push-based (از GitHub به سرور) همچنان کار می‌کند چون GitHub Actions بسته را با SCP می‌فرستد.
