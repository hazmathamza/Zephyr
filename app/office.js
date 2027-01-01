// Office generation adapter: "make a presentation about lemons" generates
// the file through Office COM automation instead of clicking the UI.
// Content comes from the configured Gemini key as strict JSON; the file is
// saved under Documents\Zephyr and opened. Nothing is faked: the saved
// file must exist and be non-empty before success is reported.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

function parseOffice(input) {
  if (typeof input !== "string") return null;
  const text = input
    .trim()
    .replace(/[.!?]+$/, "")
    .replace(/^(?:hey (?:opensky|nimbus|zephyr|halo)[,.]? )/i, "")
    .replace(/^(?:please |can you |could you )/i, "");
  const match =
    /^(?:make|create|generate|build|write)(?: me)? an? (presentation|powerpoint|slides|deck|spreadsheet|excel(?: sheet| file)?|document|word(?: document| doc)?|doc)(?: about| on| for| covering)? (.+)$/i.exec(
      text,
    );
  if (!match) return null;
  const kindWord = match[1].toLowerCase();
  const topic = match[2].trim();
  if (!topic || topic.length > 200) return null;
  const kind = /presentation|powerpoint|slides|deck/.test(kindWord)
    ? "presentation"
    : /spreadsheet|excel/.test(kindWord)
      ? "spreadsheet"
      : "document";
  return { kind, topic };
}

const prompts = {
  presentation: (topic) =>
    `Create a professional presentation about: ${topic}. Reply with ONLY JSON: {"title":"...","subtitle":"...","theme":{"name":"...","bg":"#RRGGBB","deep":"#RRGGBB","accent":"#RRGGBB","ice":"#RRGGBB","text":"#RRGGBB","muted":"#RRGGBB"},"slides":[{"layout":"content|stat|quote|timeline|cards","title":"...","bullets":["..."],"stat":{"value":"...","label":"..."},"quote":"...","imageQuery":"2-3 word photo search","steps":[{"label":"...","text":"..."}],"cards":[{"title":"...","text":"..."}],"notes":"speaker notes"}]}. Use timeline layout for sequences/processes (3-5 steps), cards layout for comparisons/categories (3 cards). Design your own theme palette to fit the topic mood: bg/deep are slide backgrounds, accent is the highlight, ice a lighter accent, text must contrast strongly on bg, muted is secondary text. Professional, restrained, one accent family. 6-8 slides: mostly content (3-4 short bullets, max 12 words each), exactly one stat slide with a real striking number, one quote or closing slide last. imageQuery on content slides. Accurate facts only, no markdown.`,
  spreadsheet: (topic) =>
    `Create a spreadsheet about: ${topic}. Reply with ONLY JSON: {"title":"...","headers":["..."],"rows":[["..."]]}. 8-15 rows of realistic, accurate data. Numbers as numbers where sensible. No markdown.`,
  document: (topic) =>
    `Write a short document about: ${topic}. Reply with ONLY JSON: {"title":"...","sections":[{"heading":"...","paragraphs":["..."]}]}. 3-5 sections, 1-2 paragraphs each, accurate. No markdown.`,
};

async function generateContent({ kind, topic, apiKey, fetchImpl = fetch }) {
  if (!apiKey) throw Error("Office generation needs the Gemini key set up.");
  const res = await fetchImpl(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompts[kind](topic) }] }],
        generationConfig: { responseMimeType: "application/json" },
      }),
    },
  );
  if (!res.ok) throw Error(`Content generation failed (${res.status}).`);
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  const content = JSON.parse(text);
  if (!content.title) throw Error("Generated content was incomplete.");
  return content;
}

async function generateText({ prompt, apiKey, fetchImpl = fetch }) {
  if (!apiKey) throw Error("This needs the Gemini key set up.");
  const res = await fetchImpl(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
    },
  );
  if (!res.ok) throw Error(`Generation failed (${res.status}).`);
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
}

const slug = (topic) =>
  topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "untitled";

// Fixed PowerShell COM scripts; content arrives as a JSON file path, never
// interpolated into the script.
const scripts = {
  presentation: `
$ErrorActionPreference='Stop'
$content = Get-Content -Raw $args[0] | ConvertFrom-Json
$app = New-Object -ComObject PowerPoint.Application
$pres = $app.Presentations.Add()
$pres.PageSetup.SlideWidth = 960
$pres.PageSetup.SlideHeight = 540
$t = $content.themeColors
$bg = [Convert]::ToInt32($t.bg, 16)
$deep = [Convert]::ToInt32($t.deep, 16)
$accent = [Convert]::ToInt32($t.accent, 16)
$ice = [Convert]::ToInt32($t.ice, 16)
$text = [Convert]::ToInt32($t.text, 16)
$muted = [Convert]::ToInt32($t.muted, 16)
function Add-Text($slide, $x, $y, $w, $h, $txt, $size, $color, $bold) {
  $box = $slide.Shapes.AddTextbox(1, $x, $y, $w, $h)
  $range = $box.TextFrame.TextRange
  $range.Text = [string]$txt
  $range.Font.Name = 'Segoe UI'
  $range.Font.Size = $size
  $range.Font.Bold = $bold
  $range.Font.Color.RGB = $color
  $box.TextFrame.WordWrap = $true
  return $box
}
function Add-Rect($slide, $x, $y, $w, $h, $color) {
  $shape = $slide.Shapes.AddShape(1, $x, $y, $w, $h)
  $shape.Fill.ForeColor.RGB = $color
  $shape.Line.Visible = $false
  return $shape
}
function Add-Shape($slide, $type, $x, $y, $w, $h, $color, $transparency) {
  $shape = $slide.Shapes.AddShape($type, $x, $y, $w, $h)
  $shape.Fill.ForeColor.RGB = $color
  if ($transparency) { try { $shape.Fill.Transparency = $transparency } catch {} }
  $shape.Line.Visible = $false
  try { $shape.Shadow.Visible = $false } catch {}
  return $shape
}
function Add-Decor($slide) {
  # Corner rings + diagonal accent band, low transparency.
  Add-Shape $slide 9 820 -90 260 260 $accent 0.88 | Out-Null
  Add-Shape $slide 9 880 -50 170 170 $ice 0.9 | Out-Null
  $band = Add-Shape $slide 1 -40 500 420 10 $accent 0.25
  try { $band.Rotation = -4 } catch {}
}
function Finish-Slide($slide, $notes) {
  try { $slide.SlideShowTransition.EntryEffect = 48 } catch { try { $slide.SlideShowTransition.EntryEffect = 10 } catch {} }
  try { $slide.SlideShowTransition.Duration = 0.6 } catch {}
  if ($notes) { try { $slide.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text = $notes } catch {} }
}
$slide = $pres.Slides.Add(1, 12)
Add-Rect $slide 0 0 960 540 $deep | Out-Null
Add-Decor $slide
Add-Rect $slide 72 150 56 5 $accent | Out-Null
Add-Text $slide 72 175 760 130 $content.title 44 $text $true | Out-Null
if ($content.subtitle) { Add-Text $slide 72 320 700 60 $content.subtitle 20 $ice $false | Out-Null }
Finish-Slide $slide $null
$i = 2
foreach ($item in $content.slides) {
  $slide = $pres.Slides.Add($i, 12); $i++
  Add-Rect $slide 0 0 960 540 $bg | Out-Null
  Add-Decor $slide
  $hasImage = $item.image -and (Test-Path $item.image)
  if ($item.layout -eq 'stat' -and $item.stat) {
    Add-Text $slide 72 110 816 160 $item.stat.value 88 $accent $true | Out-Null
    Add-Text $slide 72 295 700 50 $item.stat.label 24 $text $false | Out-Null
    Add-Text $slide 72 365 700 40 $item.title 16 $muted $false | Out-Null
  } elseif ($item.layout -eq 'quote') {
    Add-Rect $slide 72 150 5 180 $accent | Out-Null
    $quote = if ($item.quote) { $item.quote } else { $item.title }
    Add-Text $slide 110 160 740 180 $quote 32 $text $false | Out-Null
  } elseif ($item.layout -eq 'timeline' -and $item.steps) {
    Add-Rect $slide 72 64 44 4 $accent | Out-Null
    Add-Text $slide 72 82 800 70 $item.title 30 $text $true | Out-Null
    Add-Rect $slide 90 300 780 4 $accent | Out-Null
    $n = $item.steps.Count
    for ($k = 0; $k -lt $n; $k++) {
      $x = 90 + ($k * (780 / [Math]::Max($n - 1, 1)))
      Add-Shape $slide 9 ($x - 26) 276 52 52 $accent 0 | Out-Null
      Add-Text $slide ($x - 26) 288 52 30 ($k + 1) 18 $deep $true | Out-Null
      Add-Text $slide ($x - 80) 345 160 34 $item.steps[$k].label 15 $text $true | Out-Null
      Add-Text $slide ($x - 80) 382 160 80 $item.steps[$k].text 12 $muted $false | Out-Null
    }
  } elseif ($item.layout -eq 'cards' -and $item.cards) {
    Add-Rect $slide 72 64 44 4 $accent | Out-Null
    Add-Text $slide 72 82 800 70 $item.title 30 $text $true | Out-Null
    $n = [Math]::Min($item.cards.Count, 3)
    for ($k = 0; $k -lt $n; $k++) {
      $x = 72 + ($k * 278)
      $card = Add-Shape $slide 5 $x 185 252 250 $deep 0
      try { $card.Line.ForeColor.RGB = $accent } catch {}
      $card.Line.Visible = $true
      $card.Line.Weight = 1.5
      Add-Shape $slide 9 ($x + 24) 209 44 44 $accent 0 | Out-Null
      Add-Text $slide ($x + 24) 218 44 28 ($k + 1) 16 $deep $true | Out-Null
      Add-Text $slide ($x + 24) 272 204 44 $item.cards[$k].title 19 $text $true | Out-Null
      Add-Text $slide ($x + 24) 322 204 100 $item.cards[$k].text 13 $muted $false | Out-Null
    }
  } else {
    $textWidth = if ($hasImage) { 500 } else { 800 }
    Add-Rect $slide 72 64 44 4 $accent | Out-Null
    Add-Text $slide 72 82 $textWidth 70 $item.title 30 $text $true | Out-Null
    $y = 175
    foreach ($bullet in $item.bullets) {
      Add-Rect $slide 72 ($y + 10) 8 8 $accent | Out-Null
      Add-Text $slide 98 $y ($textWidth - 26) 64 $bullet 17 $text $false | Out-Null
      $y += 72
    }
    if ($hasImage) {
      # Offset accent frame behind, photo cropped to fill, caption overlay.
      Add-Rect $slide 634 78 268 412 $accent | Out-Null
      $pic = $slide.Shapes.AddPicture($item.image, $false, $true, 620, 64, 268, 412)
      $pic.LockAspectRatio = $false
      try { $pic.Line.ForeColor.RGB = $accent; $pic.Line.Weight = 2 } catch {}
      $bar = Add-Rect $slide 620 428 268 48 $deep
      try { $bar.Fill.Transparency = 0.18 } catch {}
      if ($item.imageQuery) {
        Add-Text $slide 636 440 240 28 $item.imageQuery 12 $ice $false | Out-Null
      }
    }
  }
  Add-Text $slide 880 500 40 24 ($i - 1) 12 $muted $false | Out-Null
  Finish-Slide $slide $item.notes
}
$pres.SaveAs($args[1])
try { $app.Visible = -1 } catch {}
`,
  spreadsheet: `
$ErrorActionPreference='Stop'
$content = Get-Content -Raw $args[0] | ConvertFrom-Json
$app = New-Object -ComObject Excel.Application
$book = $app.Workbooks.Add()
$sheet = $book.Worksheets.Item(1)
$sheet.Name = 'Sheet1'
$col = 1
foreach ($h in $content.headers) { $sheet.Cells.Item(1, $col) = $h; $sheet.Cells.Item(1, $col).Font.Bold = $true; $col++ }
$row = 2
foreach ($r in $content.rows) {
  $col = 1
  foreach ($cell in $r) { $sheet.Cells.Item($row, $col) = $cell; $col++ }
  $row++
}
$sheet.Columns.AutoFit() | Out-Null
$book.SaveAs($args[1])
try { $app.Visible = -1 } catch {}
`,
  document: `
$ErrorActionPreference='Stop'
$content = Get-Content -Raw $args[0] | ConvertFrom-Json
$app = New-Object -ComObject Word.Application
$doc = $app.Documents.Add()
$sel = $app.Selection
$sel.Style = 'Title'; $sel.TypeText($content.title); $sel.TypeParagraph()
foreach ($section in $content.sections) {
  $sel.Style = 'Heading 1'; $sel.TypeText($section.heading); $sel.TypeParagraph()
  foreach ($p in $section.paragraphs) {
    $sel.Style = 'Normal'; $sel.TypeText($p); $sel.TypeParagraph()
  }
}
$doc.SaveAs($args[1])
try { $app.Visible = -1 } catch {}
`,
};

const extensions = {
  presentation: "pptx",
  spreadsheet: "xlsx",
  document: "docx",
};

const fallbackTheme = {
  bg: "0x1A0D07",
  deep: "0x26160B",
  accent: "0xF8BD38",
  ice: "0xFCD37D",
  text: "0xFFFFFF",
  muted: "0xC7B8A8",
};
// The model designs the palette; we only validate shape and contrast.
function validTheme(theme) {
  const hex = /^#([0-9a-f]{6})$/i;
  const out = {};
  for (const key of ["bg", "deep", "accent", "ice", "text", "muted"]) {
    const match = hex.exec(theme?.[key] || "");
    if (!match) return fallbackTheme;
    // PowerPoint RGB is BGR-packed.
    const v = match[1];
    out[key] = "0x" + v.slice(4, 6) + v.slice(2, 4) + v.slice(0, 2);
  }
  const lum = (packed) => {
    const n = parseInt(packed.slice(2), 16);
    const r = n & 255,
      g = (n >> 8) & 255,
      b = (n >> 16) & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  };
  if (Math.abs(lum(out.bg) - lum(out.text)) < 0.45) return fallbackTheme;
  return out;
}

async function fetchSlideImages(content, fetchImpl = fetch) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zephyr-img-"));
  for (const [index, slide] of (content.slides || []).entries()) {
    if (!slide.imageQuery) continue;
    try {
      const api =
        "https://commons.wikimedia.org/w/api.php?action=query&generator=search" +
        `&gsrsearch=${encodeURIComponent(slide.imageQuery + " filetype:bitmap")}` +
        "&gsrnamespace=6&gsrlimit=5&prop=imageinfo&iiprop=url|mime&iiurlwidth=1600&format=json";
      const headers = {
        "user-agent": "Zephyr/1.0 (personal presentation builder)",
      };
      const data = await (await fetchImpl(api, { headers })).json();
      const info = Object.values(data.query?.pages || {})
        .map((page) => page.imageinfo?.[0])
        .find((i) => i && /image\/(jpeg|png)/.test(i.mime || ""));
      if (!info?.thumburl) continue;
      const img = await fetchImpl(info.thumburl, { headers });
      if (!img.ok) continue;
      const file = path.join(dir, `slide-${index}.jpg`);
      fs.writeFileSync(file, Buffer.from(await img.arrayBuffer()));
      slide.image = file;
    } catch {}
  }
  return content;
}

async function buildOfficeFile({ kind, topic, content, onStep }) {
  if (kind === "presentation") {
    onStep?.("photos");
    content = await fetchSlideImages(content);
    content.themeColors = validTheme(content.theme);
  }
  if (process.platform !== "win32")
    throw Error("Office generation is Windows-only in this fork.");
  const dir = path.join(os.homedir(), "Documents", "Zephyr");
  fs.mkdirSync(dir, { recursive: true });
  let file = path.join(dir, `${slug(topic)}.${extensions[kind]}`);
  if (fs.existsSync(file)) {
    const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, "");
    file = path.join(dir, `${slug(topic)}-${stamp}.${extensions[kind]}`);
  }
  onStep?.("build");
  const stamp = Date.now();
  const jsonFile = path.join(os.tmpdir(), `zephyr-office-${stamp}.json`);
  const scriptFile = path.join(os.tmpdir(), `zephyr-office-${stamp}.ps1`);
  fs.writeFileSync(jsonFile, JSON.stringify(content));
  fs.writeFileSync(scriptFile, scripts[kind]);
  try {
    await promisify(execFile)(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        scriptFile,
        jsonFile,
        file,
      ],
      { timeout: 120000, windowsHide: true },
    );
  } finally {
    fs.rmSync(jsonFile, { force: true });
    fs.rmSync(scriptFile, { force: true });
  }
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat || stat.size < 1000) throw Error("Office didn't produce the file.");
  return file;
}

// Edits to the just-opened Office file.
function parseOfficeEdit(input) {
  if (typeof input !== "string") return null;
  const text = input.trim().replace(/[.!?]+$/, "");
  let m;
  if ((m = /^(?:change|set) (?:the )?title to (.+)$/i.exec(text)))
    return { action: "title", value: m[1].trim() };
  if (
    (m =
      /^add (?:a )?(.+?) slide(?: to (?:the )?(?:presentation|deck|slides))?$/i.exec(
        text,
      )) &&
    !/^(?:a|the)$/i.test(m[1])
  )
    return { action: "add-slide", value: m[1].trim() };
  if ((m = /^add (?:a )?slide (?:about|on|for) (.+)$/i.exec(text)))
    return { action: "add-slide", value: m[1].trim() };
  if ((m = /^(?:delete|remove) slide (\d+)$/i.exec(text)))
    return { action: "delete-slide", value: Number(m[1]) };
  if ((m = /^(?:change|set) (?:the )?accent(?: color)? to (.+)$/i.exec(text)))
    return { action: "accent", value: m[1].trim().toLowerCase() };
  if (
    (m =
      /^make (?:it|the presentation|the deck|this) (?:more )?(blue|red|green|yellow|orange|purple|pink|teal)$/i.exec(
        text,
      ))
  )
    return { action: "accent", value: m[1].toLowerCase() };
  return null;
}

const accentColors = {
  blue: "#38BDF8",
  red: "#F87171",
  green: "#4ADE80",
  yellow: "#FACC15",
  orange: "#FB923C",
  purple: "#A78BFA",
  pink: "#F472B6",
  teal: "#2DD4BF",
};

async function editPresentation({ file, edit, content, apiKey }) {
  if (process.platform !== "win32")
    throw Error("Office edits are Windows-only in this fork.");
  let payload = { ...edit };
  if (edit.action === "add-slide" && /^thank/i.test(edit.value)) {
    payload.slide = {
      layout: "quote",
      title: "Thank you",
      quote: "Thank you",
      bullets: [],
    };
    payload.themeColors = content?.themeColors || validTheme(content?.theme);
  } else if (edit.action === "add-slide") {
    const generated = await generateContent({
      kind: "presentation",
      topic: edit.value,
      apiKey,
    });
    payload.slide = generated.slides?.[0] || {
      layout: "content",
      title: edit.value,
      bullets: [],
    };
    payload.themeColors = content?.themeColors || validTheme(content?.theme);
    payload = await fetchSlideImages({ slides: [payload.slide] }).then((c) => ({
      ...payload,
      slide: c.slides[0],
    }));
  }
  if (edit.action === "accent") {
    const hex = accentColors[edit.value] || edit.value;
    payload.themeColors = validTheme({
      bg: "#0B1220",
      deep: "#070D18",
      accent: hex,
      ice: hex,
      text: "#FFFFFF",
      muted: "#94A3B8",
    });
  }
  const stamp = Date.now();
  const jsonFile = path.join(os.tmpdir(), `zephyr-edit-${stamp}.json`);
  const scriptFile = path.join(os.tmpdir(), `zephyr-edit-${stamp}.ps1`);
  fs.writeFileSync(jsonFile, JSON.stringify(payload));
  fs.writeFileSync(scriptFile, editScript);
  try {
    await promisify(execFile)(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        scriptFile,
        jsonFile,
        file,
      ],
      { timeout: 120000, windowsHide: true },
    );
  } finally {
    fs.rmSync(jsonFile, { force: true });
    fs.rmSync(scriptFile, { force: true });
  }
}

const editScript = `
$ErrorActionPreference='Stop'
$edit = Get-Content -Raw $args[0] | ConvertFrom-Json
try { $app = [Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application') }
catch { $app = New-Object -ComObject PowerPoint.Application }
$pres = $null
foreach ($p in $app.Presentations) { if ($p.FullName -eq $args[1]) { $pres = $p } }
if (-not $pres) { $pres = $app.Presentations.Open($args[1]) }
if ($edit.action -eq 'title') {
  $slide = $pres.Slides.Item(1)
  foreach ($shape in $slide.Shapes) {
    if ($shape.HasTextFrame -and $shape.TextFrame.HasText -and $shape.Top -gt 150 -and $shape.Top -lt 260) {
      $shape.TextFrame.TextRange.Text = $edit.value; break
    }
  }
} elseif ($edit.action -eq 'delete-slide') {
  if ($edit.value -ge 1 -and $edit.value -le $pres.Slides.Count) {
    $pres.Slides.Item($edit.value).Delete()
  }
} elseif ($edit.action -eq 'add-slide') {
  $t = $edit.themeColors
  $bg = [Convert]::ToInt32($t.bg, 16); $accent = [Convert]::ToInt32($t.accent, 16)
  $text = [Convert]::ToInt32($t.text, 16); $ice = [Convert]::ToInt32($t.ice, 16)
  $slide = $pres.Slides.Add($pres.Slides.Count + 1, 12)
  $rect = $slide.Shapes.AddShape(1, 0, 0, 960, 540)
  $rect.Fill.ForeColor.RGB = $bg; $rect.Line.Visible = $false
  $bar = $slide.Shapes.AddShape(1, 72, 64, 44, 4)
  $bar.Fill.ForeColor.RGB = $accent; $bar.Line.Visible = $false
  if ($edit.slide.layout -eq 'quote') {
    $bar2 = $slide.Shapes.AddShape(1, 452, 190, 56, 5)
    $bar2.Fill.ForeColor.RGB = $accent; $bar2.Line.Visible = $false
    $big = $slide.Shapes.AddTextbox(1, 180, 220, 600, 110)
    $r = $big.TextFrame.TextRange; $r.Text = [string]$edit.slide.quote
    $r.Font.Name = 'Segoe UI'; $r.Font.Size = 54; $r.Font.Bold = $true
    $r.Font.Color.RGB = $text; $r.ParagraphFormat.Alignment = 2
  }
  if ($edit.slide.layout -ne 'quote') {
  $titleBox = $slide.Shapes.AddTextbox(1, 72, 82, 500, 70)
  $range = $titleBox.TextFrame.TextRange
  $range.Text = [string]$edit.slide.title
  $range.Font.Name = 'Segoe UI'; $range.Font.Size = 30
  $range.Font.Bold = $true; $range.Font.Color.RGB = $text
  $y = 175
  foreach ($bullet in $edit.slide.bullets) {
    $dot = $slide.Shapes.AddShape(1, 72, ($y + 10), 8, 8)
    $dot.Fill.ForeColor.RGB = $accent; $dot.Line.Visible = $false
    $box = $slide.Shapes.AddTextbox(1, 98, $y, 474, 64)
    $r = $box.TextFrame.TextRange; $r.Text = [string]$bullet
    $r.Font.Name = 'Segoe UI'; $r.Font.Size = 17; $r.Font.Color.RGB = $text
    $box.TextFrame.WordWrap = $true
    $y += 72
  }
  }
  if ($edit.slide.image -and (Test-Path $edit.slide.image)) {
    $frame = $slide.Shapes.AddShape(1, 634, 78, 268, 412)
    $frame.Fill.ForeColor.RGB = $accent; $frame.Line.Visible = $false
    $pic = $slide.Shapes.AddPicture($edit.slide.image, $false, $true, 620, 64, 268, 412)
    $pic.LockAspectRatio = $false
    try { $pic.Line.ForeColor.RGB = $accent; $pic.Line.Weight = 2 } catch {}
  }
  try { $slide.SlideShowTransition.EntryEffect = 48 } catch {}
} elseif ($edit.action -eq 'accent') {
  $accent = [Convert]::ToInt32($edit.themeColors.accent, 16)
  foreach ($slide in $pres.Slides) {
    foreach ($shape in $slide.Shapes) {
      if ($shape.Width -le 60 -and $shape.Height -le 12 -and $shape.Fill.Visible) {
        $shape.Fill.ForeColor.RGB = $accent
      }
    }
  }
}
$pres.Save()
try { $app.Visible = -1 } catch {}
`;

module.exports = {
  parseOffice,
  parseOfficeEdit,
  editPresentation,
  generateContent,
  generateText,
  buildOfficeFile,
  fetchSlideImages,
  validTheme,
  slug,
};
