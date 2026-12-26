# Deploy PDF Jugaad on your VPS

For the VPS that already runs your other projects. Nothing here stops Nginx, touches another site or changes the firewall.

| What | Value |
|---|---|
| VPS | `prahlad@50.6.44.245` |
| Site | `https://pdf.prahladsingh.in` |
| GitHub repo | `https://github.com/PrahladWebDev/pdf-jugaad` |
| Code on VPS | `/var/www/projects/pdf-jugaad` |
| Served from | `/var/www/projects/pdf-jugaad/dist` (plain files, by Nginx) |
| Port, PM2, database, `.env` | None. It is a static site |

Steps 1–7 are one-time. After step 8, every `git push` to `main` deploys by itself.

> **Laptop** = your Windows PC, in PowerShell (one command per line, no `&&`).
> **VPS** = after `ssh prahlad@50.6.44.245`.

---

## 1. DNS: already done

The A record `pdf` → `50.6.44.245` is in Hostinger. Check it on the laptop:

```powershell
nslookup pdf.prahladsingh.in
```

It must show `50.6.44.245`.

## 2. Push the code to GitHub (Laptop)

1. On GitHub, make a new **empty** repo called `pdf-jugaad`: no README, no .gitignore.
2. In PowerShell, go to the unzipped folder, the one with `package.json` in it:

```powershell
cd $HOME\Downloads\pdf-jugaad
git init
git add .
git commit -m "PDF Jugaad"
git branch -M main
git remote add origin https://github.com/PrahladWebDev/pdf-jugaad.git
git push -u origin main
```

This first push starts the GitHub workflow. It only runs the tests, because the secrets are not there yet. That is fine.

**Already pushed an older version?** Copy the new files over your project folder, then:

```powershell
git add .
git commit -m "Add automatic deploy"
git push
```

## 3. Pre-flight checks (VPS)

```bash
ssh prahlad@50.6.44.245
```

```bash
node -v          # must be v20.19 or newer in v20, or v22.12 or newer
nginx -v
free -h
swapon --show
```

- **`node -v` says command not found?** Run `source ~/.nvm/nvm.sh` and try again.
- **Node is too old?** Don't upgrade it for the whole server, because your other apps use it. With nvm, run `nvm install 22` and then `nvm use 22` before step 4. Automatic deploys use nvm's default version, so ask before changing that.
- **Memory:** the build needs about 600 MB for a few seconds. If "available" is lower than that and `swapon --show` prints nothing, add swap once:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 4. Clone and build (VPS)

```bash
cd /var/www/projects
git clone https://github.com/PrahladWebDev/pdf-jugaad.git
cd pdf-jugaad
npm ci
npm run build
ls dist
```

You should see `index.html`, `assets`, `favicon.svg` and `licences.txt`.

If the repo is private, the clone asks for a login. Use the same method as your other private repos, because `git pull` must later work without asking.

## 5. Nginx (VPS)

```bash
cd /var/www/projects/pdf-jugaad
sudo cp deploy/nginx.conf /etc/nginx/sites-available/pdf.prahladsingh.in
sudo ln -s /etc/nginx/sites-available/pdf.prahladsingh.in /etc/nginx/sites-enabled/
sudo nginx -t
```

`nginx -t` **must** print `syntax is ok` and `test is successful`. Only then:

```bash
sudo systemctl reload nginx
curl -s -H "Host: pdf.prahladsingh.in" http://127.0.0.1/ | grep -o "<title>.*</title>"
```

It should print the PDF Jugaad title.

If `nginx -t` fails, do not reload. Remove the link and look at the error:

```bash
sudo rm /etc/nginx/sites-enabled/pdf.prahladsingh.in
```

## 6. SSL (VPS)

```bash
sudo certbot --nginx -d pdf.prahladsingh.in
```

If it asks about redirecting HTTP to HTTPS, choose redirect. Certbot adds HTTPS to that Nginx file and sets up renewal. **Don't copy `deploy/nginx.conf` over it again later**, or you lose the HTTPS part.

## 7. Check it

1. Open `https://pdf.prahladsingh.in` and click **Try a sample**.
2. Open **Edit**, click some text, change it and press **Change text**.
3. Press **Save**. The PDF should download.
4. Open **Size & scan** → **Read text in pictures and scans (OCR)**, choose **All pages** and run it. This checks that the larger files load.
5. Open the site on your phone.

## 8. Automatic deploy (GitHub Actions)

The repo has `.github/workflows/deploy.yml`. On every push to `main` it:

1. **On GitHub:** installs, runs the engine tests and builds the site. If any of this fails, nothing is deployed.
2. **On the VPS:** runs `deploy/update.sh`, which does `git pull`, `npm ci` and a build in a separate folder, then swaps it in. Visitors see the old version until the new one is ready. If the site stops answering after the swap, the old version is put back.

It needs the same secrets as your other repos. GitHub → **pdf-jugaad** repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:

| Secret | Value |
|---|---|
| `VPS_HOST` | `50.6.44.245` |
| `VPS_USER` | `prahlad` |
| `VPS_SSH_KEY` | the same private deploy key you use for Ansuljhi / GathaLok, including the BEGIN and END lines |
| `VPS_PORT` | only if SSH is not on port 22 |

GitHub never shows a saved secret again, so take the private key from where you first saved it.

Test it now: GitHub → **Actions** → **Test and deploy** → **Run workflow**. Both `test` and `deploy` should turn green, and the last lines of the deploy step should say `Live: https://pdf.prahladsingh.in`.

- **Without the secrets,** the workflow still tests every push and shows a note that nothing was deployed. It does not fail.
- **Before steps 1–6 are done,** the deploy step stops with "First-time setup is not done", and nothing changes on the server.

From now on, deploying is just this on the laptop:

```powershell
git add .
git commit -m "What changed"
git push
```

## Updating by hand (VPS)

The same script the workflow uses:

```bash
bash /var/www/projects/pdf-jugaad/deploy/update.sh
```

## Going back to the previous version

Quick, straight on the VPS:

```bash
cd /var/www/projects/pdf-jugaad
mv dist dist-bad
mv dist-old dist
rm -rf dist-bad
```

Then undo the change in Git on the laptop, or the next push brings it back:

```powershell
git revert HEAD
git push
```

## Backups

None needed. The site stores no files and has no database. Everything is in Git.

## Troubleshooting

| Problem | Cause / fix |
|---|---|
| 403 Forbidden or 404 | `dist` is missing. Run `ls /var/www/projects/pdf-jugaad/dist`, then `npm run build`. Details: `sudo tail -20 /var/log/nginx/error.log` |
| 500 Internal Server Error | Same cause: `dist/index.html` is missing. Build again |
| Another of your sites opens | The link in step 5 is missing, or Nginx was not reloaded |
| `certbot` DNS / NXDOMAIN error | Check `nslookup pdf.prahladsingh.in`, wait a few minutes and try again |
| `npm run build` prints "Killed" | Not enough memory. Add swap (step 3) |
| `npm ci` says "Unsupported engine", or the build fails on Node | Node is too old (step 3) |
| `git pull` says "Not possible to fast-forward" or "local changes" | Files were edited on the VPS. Run `git status` there. If you don't need those edits: `git checkout .` |
| Action: `Permission denied (publickey)` | `VPS_SSH_KEY` is wrong or incomplete, or its public key is not in `~/.ssh/authorized_keys` of `prahlad` |
| Action: "First-time setup is not done" | Do steps 1–6 once on the VPS |
| Action: "npm was not found" | Node comes from nvm. Check that `~/.nvm/nvm.sh` exists for `prahlad` |
| Action: `git pull` asks for a username | The repo is private and the VPS has no saved access. Set up a GitHub deploy key on the VPS, or make the repo public |
| Old design still shows | Press `Ctrl + F5` |
| Another site broke after step 5 | `sudo rm /etc/nginx/sites-enabled/pdf.prahladsingh.in`, then `sudo systemctl reload nginx` |
