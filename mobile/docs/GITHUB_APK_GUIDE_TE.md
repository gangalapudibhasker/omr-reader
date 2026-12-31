# GitHub Actions ద్వారా APK ఫైల్ తయారు చేసే విధానం (Step-by-Step)

మీ కంప్యూటర్‌లో Flutter ఇన్‌స్టాల్ చేయకుండానే ఉచితంగా `.apk` ఫైల్‌ను క్లౌడ్‌లో బిల్డ్ చేసి డౌన్‌లోడ్ చేసుకోవచ్చు.

## దశ 1: GitHub లో కొత్త Repository క్రియేట్ చేయండి
1. [github.com](https://github.com) లో లాగిన్ అవ్వండి.
2. కుడి పైభాగంలో **`+`** → **`New repository`** క్లిక్ చేయండి.
3. Repository పేరు: `omr-reader` అని ఇవ్వండి (Public లేదా Private ఏదైనా పర్లేదు).
4. **`Create repository`** క్లిక్ చేయండి.

## దశ 2: ఈ ప్రాజెక్ట్‌ను GitHub కు Push చేయండి
మీ కంప్యూటర్‌లో **OMR Reader** ఫోల్డర్‌లో PowerShell ఓపెన్ చేసి ఈ కమాండ్‌లు రన్ చేయండి (`YOUR_USERNAME` స్థానంలో మీ GitHub యూజర్‌నేమ్ ఇవ్వండి):

```powershell
git init
git add .
git commit -m "Initial Flutter OMR Reader app"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/omr-reader.git
git push -u origin main
```

> **గమనిక:** `.github/workflows/build-apk.yml` ఫైల్ కూడా తప్పకుండా push అవ్వాలి (దానివల్లే ఆటోమేటిక్‌గా APK బిల్డ్ అవుతుంది).

## దశ 3: APK Build పూర్తయ్యే వరకు వేచి ఉండండి
1. GitHub లో మీ repository ఓపెన్ చేసి **`Actions`** ట్యాబ్ క్లిక్ చేయండి.
2. **`Build Android APK`** workflow ఆటోమేటిక్‌గా రన్ అవుతుంది (మొదటిసారి ~8–12 నిమిషాలు పడుతుంది).
3. ఎప్పుడైనా మళ్లీ బిల్డ్ చేయాలంటే **`Build Android APK`** → **`Run workflow`** క్లిక్ చేయండి.
   - `build_mode`: `release` (సాధారణ ఉపయోగం కోసం).
   - `split_per_abi`: `false` (అన్ని Android ఫోన్లలో పనిచేసే ఒకే universal APK కోసం). చిన్న ఫైల్ కావాలంటే `true` పెట్టండి.

## దశ 4: APK డౌన్‌లోడ్ చేసి మొబైల్‌లో ఇన్‌స్టాల్ చేయండి
1. ఆకుపచ్చ టిక్ (✅) వచ్చిన తర్వాత ఆ workflow run మీద క్లిక్ చేయండి.
2. కింద ఉన్న **`Artifacts`** సెక్షన్‌లో **`omr-reader-apk`** డౌన్‌లోడ్ చేయండి.
3. వచ్చిన `.zip` ఫైల్‌ను Extract చేసి, లోపల ఉన్న **`app-release.apk`** ను మీ Android ఫోన్‌కు (WhatsApp / USB / Google Drive ద్వారా) పంపండి.
4. ఫోన్‌లో APK మీద ట్యాప్ చేసి, అడిగితే **"Install unknown apps"** అనుమతి ఇచ్చి ఇన్‌స్టాల్ చేయండి.

## దశ 5: OMR షీట్ ప్రింట్ చేయడం
- [templates/omr_sheet_100mcq_a4.pdf](../templates/omr_sheet_100mcq_a4.pdf) ను **A4 పేపర్‌పై 100% scale** వద్ద ప్రింట్ చేయండి (*Fit to Page* పెట్టవద్దు).
- మొదటిసారి యాప్ ఓపెన్ చేసి ముందుగా **Answer Key** సెట్ చేసి, ఆపై **Scan Sheet** తో స్కాన్ చేయండి.
