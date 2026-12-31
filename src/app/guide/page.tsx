import type { ReactNode } from "react";
import { CopyFileButton } from "@/components/CopyFileButton";

export const metadata = { title: "OMR Reader · మొబైల్ గైడ్" };

const REPO = "https://github.com/gangalapudibhasker/omr-reader";

export default function GuidePage() {
  return (
    <div lang="te" className="mx-auto max-w-2xl space-y-4 text-[15px] leading-relaxed">
      <div>
        <h1 className="text-2xl font-semibold text-chalk">మొబైల్‌లో OMR స్కాన్: step by step</h1>
        <p className="mt-2 text-mist">
          ఏ server లోనూ deploy చేయనవసరం లేదు. Android app మీ ఫోన్‌లోనే, internet లేకుండా
          స్కాన్ చేస్తుంది. Internet కావలసింది download మరియు Google Sheet sync కి మాత్రమే.
        </p>
        <div className="rounded-xl border border-good/40 bg-good/10 px-4 py-3 text-[13.5px] text-good">
          <b>కొత్త APK (ఈరోజు):</b> ① పేరు ఆటోమేటిక్‌గా ప్రింట్ అవుతుంది ② ఎన్ని మొబైల్స్ నుంచి
          స్కాన్ చేసినా అన్ని రికార్డ్స్ ప్రతి మొబైల్‌లో కనిపిస్తాయి ③ మీరు ఎదుర్కొన్న
          “<span className="font-mono">object is unsendable</span>” error సరిచేయబడింది.
        </div>
      </div>

      <div className="grid gap-2">
        <Download href="/downloads/omr-reader.apk" primary>
          ⬇ 1. Android APK (65 MB)
        </Download>
        <Download href="/downloads/omr-sheet-a4.pdf">⬇ 2. OMR Sheet PDF (print కోసం)</Download>
        <Download href="/downloads/google_apps_script.js">
          ⬇ 3. Google Sheet code (Apps Script)
        </Download>
        <Download href="/downloads/github-fix-files.zip">
          ⬇ 4. GitHub files (ఐచ్ఛికం — source code సేవ్ చేసుకోవడానికి మాత్రమే)
        </Download>
        <p className="text-[13px] text-warn">
          ఈ page ని మీ ఫోన్/computer బ్రౌజర్‌లో తెరిచి download చేయండి. లింక్‌ని ఇతరులకు పంపితే
          అది పని చేయకపోవచ్చు — అలాంటప్పుడు ఇక్కడ download చేసి Google Drive లేదా WhatsApp
          ద్వారా మీ ఫోన్‌కి పంపండి.
        </p>
        <p className="text-[13px] text-warn">
          ఈ link తాత్కాలికం. ఇప్పుడే download చేసి, Google Drive లో ఒక copy పెట్టుకోండి.
        </p>
      </div>

      <Step title="A. App install చేయడం">
        <li>ఈ page ని మీ Android ఫోన్ Chrome లో తెరిచి, పైన ఉన్న APK button నొక్కండి.</li>
        <li>Download అయిన <b>omr-reader.apk</b> ని నొక్కండి.</li>
        <li>“Install unknown apps” అడిగితే Chrome కి Allow ఇవ్వండి.</li>
        <li>Play Protect హెచ్చరిక వస్తే “More details → Install anyway”.</li>
        <li>
          పాత OMR Reader ఇప్పటికే ఉండి install కాకపోతే: ముందుగా పాత app లో “Excel / CSV” తో data
          save చేసుకోండి, తర్వాత uninstall చేసి మళ్లీ install చేయండి. Uninstall చేస్తే app లోని
          data పోతుంది.
        </li>
        <li>Android 7 లేదా ఆపైన, 64-bit ఫోన్ కావాలి.</li>
        <li>
          <b>“App not installed” వస్తే:</b> కొత్త APK వేరే key తో sign అయింది కాబట్టి ముందు పాత
          OMR Reader ని uninstall చేయాలి. Uninstall చేస్తే app లోని data పోతుంది — కాబట్టి పాత app
          లో “Excel / CSV” తో data ముందే export చేసుకోండి.
        </li>
      </Step>

      <Step title="B. Sheet print చేయడం">
        <li>PDF ని A4 మీద <b>100% / Actual size</b> లో print చేయండి (“Fit to page” వద్దు).</li>
        <li>నాలుగు మూలల్లోని నల్ల చతురస్రాలు పూర్తిగా, శుభ్రంగా print అవ్వాలి.</li>
        <li>విద్యార్థులు నలుపు లేదా నీలం pen తో bubble పూర్తిగా నింపాలి.</li>
        <li>Roll number మూడు అంకెలు: 7 అయితే 007, 42 అయితే 042.</li>
      </Step>

      <Step title="C. Answer Key + Student List (స్కాన్ కంటే ముందు, ఒక్కసారి)">
        <li>App తెరిచి <b>Answer Key</b> నొక్కి, 100 ప్రశ్నలకు సరైన option ఎంచుకుని
          <b>Save Key</b> నొక్కండి.</li>
        <li>
          పైన <b>👥 (Student list)</b> icon నొక్కండి. అక్కడ roll no, పేరు ఒక్కో line గా టైప్ చేయండి:
          <span className="font-mono">7, G. Dakshayani</span> · <span className="font-mono">42, P. Ramesh</span>
        </li>
        <li><b>Save (200)</b> నొక్కండి.</li>
        <li>
          <b>ఇలా చేయడం వల్ల పేరు ఖచ్చితంగా వస్తుంది:</b> sheet మీద roll no bubble చదవడం నమ్మకంగా
          ఉంటుంది. ఆ roll no తో list లోని పేరు Verify screen లో, Google Sheet లో, print లో
          ఆటోమేటిక్‌గా ప్రింట్ అవుతుంది. List లో లేని roll no అయితే handwriting OCR తో ప్రయత్నిస్తుంది
          (అది తప్పు కావచ్చు — అప్పుడు మీరు సవరించవచ్చు).
        </li>
        <li>
          Student List లేకుండా కూడా స్కాన్ చేయవచ్చు — అప్పుడు పేరు OCR నుంచి వస్తుంది. కానీ పేరు
          ఖచ్చితంగా కావాలంటే list పెట్టడం మంచిది.
        </li>
      </Step>

      <Step title="D. Cell phone తో స్కాన్ చేయడం">
        <li><b>Scan Sheet</b> నొక్కి, camera permission ఇవ్వండి.</li>
        <li>Sheet ని సమతలమైన table మీద, మంచి వెలుతురులో పెట్టండి. నీడ పడకూడదు.</li>
        <li>ఫోన్‌ని నిలువుగా, sheet కి సరిగ్గా పైన పట్టుకోండి. 4 నల్ల చతురస్రాలూ కనిపించాలి.</li>
        <li>కదలకుండా పట్టుకుంటే photo దానంతట అదే తీస్తుంది.</li>
        <li>“Batch ON” లో ఒక sheet అయ్యాక తర్వాతది పెట్టండి. 100 మందికీ ఇలాగే.</li>
        <li>చివర <b>Done</b> → Batch Review → అనుమానం ఉన్నవి సరిచూడండి → <b>Save All &amp; Sync</b>.</li>
        <li>
          <b>ముఖ్యం:</b> అసలు పరీక్షకు ముందు 3–5 నింపిన sheets స్కాన్ చేసి, చేతితో సరిపోల్చండి.
        </li>
      </Step>

      <Step title="E. Google Sheet లో marks, ranks రావడం (ఒక్కసారి setup)">
        <li>Computer లో మీ “Grade 10 Math OMR Results” Google Sheet తెరవండి.</li>
        <li><b>Extensions → Apps Script</b>.</li>
        <li>
          కింద ఉన్న button నొక్కి code ని copy చేసుకోండి (zip extract చేయనవసరం లేదు):
          <div className="mt-2">
            <CopyFileButton src="/downloads/google_apps_script.js" label="Apps Script code కాపీ చేయండి" />
          </div>
        </li>
        <li>
          Apps Script లో ఉన్న పాత code మొత్తం delete చేసి, కొత్త code paste చేసి{" "}
          <b>Save (Ctrl+S)</b> చేయండి.
        </li>
        <li>
          <b>Deploy → New deployment → Web app</b>. Execute as: <b>Me</b>, Who has access:{" "}
          <b>Anyone</b>. Deploy → Authorize.
        </li>
        <li>వచ్చిన <b>…/exec</b> URL copy చేయండి.</li>
        <li>App లో ⚙️ (Google Sheet Settings) → URL paste → <b>Save</b>.</li>
        <li>
          ఆ URL తెలిసిన ఎవరైనా మీ sheet లో data రాయగలరు. దాన్ని GitHub లో లేదా WhatsApp groups
          లో పెట్టవద్దు.
        </li>
        <li>Ranking: సమాన marks కి సమాన rank (1, 1, 2, 3), First / Second / Third Award.</li>
        <li>
          <b>ఈ Apps Script కొత్త వెర్షన్ తప్పకుండా paste చేయండి</b> — పాత వెర్షన్‌లో “ఇతర మొబైల్స్ నుంచి
          తీసుకోవడం” లేదు, అలాగే <span className="font-mono">Device</span> column లేదు.
        </li>
      </Step>

      <Step title="F. 4–5 మొబైల్స్ తో 200 మందిని స్కాన్ చేయడం">
        <li>
          ప్రతి మొబైల్‌లోనూ ఈ APK install చేసి, <b>ఒకే Answer Key</b> మరియు <b>ఒకే Student List</b> పెట్టండి
          (roll no, పేరు రెండూ ఒకటే ఉండాలి).
        </li>
        <li>
          ప్రతి మొబైల్‌లో దాని వాటా షీట్లు స్కాన్ చేయండి (ఉదా: ఒక మొబైల్‌లో 50). ఒకే roll no ని
          రెండు మొబైల్స్ లో స్కాన్ చేయకూడదు — app “already scanned” అని హెచ్చరిస్తుంది, కానీ అది
          అదే మొబైల్‌లో మాత్రమే గుర్తుంటుంది.
        </li>
        <li>
          ప్రతి మొబైల్‌లో <b>⚙️ → Sheet URL</b> అదే URL పెట్టండి. ఆపై <b>Sync Cloud</b> నొక్కినప్పుడు:
          ఆ మొబైల్ దాని రికార్డ్స్‌ని Sheet కి పంపుతుంది, <b>మరియు Sheet లో ఉన్న అన్ని రికార్డ్స్‌ని తిరిగి
          తీసుకుంటుంది</b>. ఫలితంగా మొబైల్ ఏదైనా సరే, అన్ని మొబైల్స్ రికార్డ్స్ అక్కడ కనిపిస్తాయి.
        </li>
        <li>
          అన్ని మొబైల్స్ స్కాన్ పూర్తయ్యాక, ఏ ఒక్క మొబైల్‌లోనైనా <b>Sync Cloud</b> రెండుసార్లు నొక్కండి —
          మొదటిసారి తనవి పంపింది, రెండోసారి మిగతా మొబైల్స్ వి తీసుకుంటుంది.
        </li>
        <li>
          ఆ తర్వాత <b>Excel / CSV</b> లేదా <b>Share PDF</b> నొక్కస్తే <b>అన్ని మొబైల్స్ షీట్లు కలిపి</b> —
          rank, award, పేరు సహితంగా — ఒకే list గా వస్తుంది. Google Sheet లో కూడా ఇలాగే ఉంటుంది.
        </li>
        <li>
          Sheet లో ఏ మొబైల్ నుంచి వచ్చిందో తెలియడానికి <span className="font-mono">Device</span> column
          ఉంటుంది.
        </li>
        <li>
          <b>గమనిక:</b> ఇతర మొబైల్ నుంచి వచ్చిన రికార్డ్‌లో 100 బబుల్స్ వివరాలు ఉండవు — కేవలం మార్కులు,
          పేరు, roll no మాత్రమే. అంచున బబుల్ సవరించాలంటే ఆ షీట్ స్కాన్ చేసిన మొబైల్‌లోనే చేయండి.
        </li>
      </Step>

      <Step title="G. GitHub లో push చేయడం (ఐచ్ఛికం)">
        <li>
          <b>App పని చేయడానికి ఇది అక్కర్లేదు.</b> ఇది మీ source code ని GitHub లో సేవ్ చేసుకోవడానికి,
          తర్వాత GitHub వాళ్లు ఆటోమేటిక్‌గా APK build చేసి ఇవ్వడానికి మాత్రమే. zip లో
          <span className="font-mono">UPLOAD-TO-GITHUB.txt</span> లో steps ఉన్నాయి.
        </li>
        <li>
          గమనిక: మీ GitHub password/token ఎవరికీ ఇవ్వకండి (chat లో కూడా). GitHub లో login అయి
          మీరే upload చేయడమే సురక్షితం.
        </li>
        <li>
          <b>GitHub files</b> zip download చేసి extract చేయండి. లోపల మొత్తం{" "}
          <span className="font-mono">lib</span> folder,{" "}
          <span className="font-mono">.github</span>, <span className="font-mono">android/app/proguard-rules.pro</span>,
          మరియు <span className="font-mono">docs/google_apps_script.js</span> ఉంటాయి.
        </li>
        <li>
          <A href={`${REPO}/upload/main`}>ఈ upload page</A> తెరిచి GitHub లో login అవ్వండి.
        </li>
        <li>
          Extract అయిన <b>lib</b> మరియు <b>.github</b> folders రెండింటినీ ఆ page లోకి drag చేయండి.
        </li>
        <li>
          Extract అయిన <span className="font-mono">android/app/proguard-rules.pro</span> ఫైల్ కోసం
          GitHub లో <A href={`${REPO}/new/main?filename=android/app/proguard-rules.pro`}>కొత్త ఫైల్</A>{" "}
          తెరిచి, దాని content paste చేసి <b>Commit changes</b> నొక్కండి.
        </li>
        <li><b>Commit changes</b> నొక్కండి.</li>
        <li>
          <A href={`${REPO}/actions`}>Actions</A> tab లో ఆకుపచ్చ ✅ వచ్చేవరకు ఆగండి (సుమారు 10–15
          నిమిషాలు). ఆ run లో <b>Artifacts → omr-reader-apk</b> download చేయవచ్చు.
        </li>
        <li>
          GitHub APK వేరే key తో sign అవుతుంది. దాన్ని పెట్టాలంటే ముందు app uninstall చేయాలి, కాబట్టి
          data ముందే export చేయండి.
        </li>
      </Step>

      <p className="rounded-xl border border-line bg-panel p-4 text-mist">
        ఎక్కడైనా ఆగిపోతే, ఆ screen యొక్క screenshot తీసి chat లో పంపండి. ఏ step (A–G) అని చెప్పండి.
      </p>
    </div>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card p-4">
      <h2 className="font-semibold text-accent">{title}</h2>
      <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-chalk/90">{children}</ol>
    </section>
  );
}

function Download({
  href,
  children,
  primary,
}: {
  href: string;
  children: ReactNode;
  primary?: boolean;
}) {
  return (
    <a
      href={href}
      download
      className={`rounded-xl px-4 py-3 text-center font-semibold ${
        primary ? "bg-accent text-ink" : "border border-line bg-panel text-chalk"
      }`}
    >
      {children}
    </a>
  );
}

function A({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-accent underline">
      {children}
    </a>
  );
}
