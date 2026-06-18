# Employee Safe Commute Dashboard

Employee Safe Commute Dashboard is a static enterprise safety portal for helping employees make better commute decisions during monsoon rain, storms, traffic disruption, public transport delays, and emergency conditions.

The site consolidates city-specific commute dashboards into one simple landing page with clear risk indicators, source freshness cues, and quick access to emergency and official source links.

## Included Cities

- Mumbai Daily Navigator
- Delhi Daily Navigator
- Bengaluru Intelligence

## Project Structure

```text
index.html
cities/
  mumbai.html
  delhi.html
  bengaluru.html
assets/
  css/
  js/
  icons/
  images/
docs/
originals/
```

The `originals/` folder preserves untouched copies of the dashboard files that were used as the base for the organized site.

## Run Locally

This is a static HTML site. From the project root, run:

```powershell
python -m http.server 8080
```

Then open:

```text
http://localhost:8080/
```

Confirm these routes:

- `http://localhost:8080/`
- `http://localhost:8080/cities/mumbai.html`
- `http://localhost:8080/cities/delhi.html`
- `http://localhost:8080/cities/bengaluru.html`

## Deploy

### Vercel

Deploy from the project root:

```powershell
npx vercel --prod
```

For Windows PowerShell environments where script execution blocks `npx`, use:

```powershell
npx.cmd vercel --prod
```

No build step is required.

### GitHub + Vercel

1. Create a GitHub repository.
2. Push this project to the repository.
3. In Vercel, import the GitHub repository as a static site.
4. Keep the project root as the root directory.
5. Leave build command and output directory blank unless Vercel asks for a framework preset.

## Important Operating Note

Verify official sources before travel during severe weather or emergency conditions.
