/* Tests für shared/ifclinks.js – Aufruf: node shared/ifclinks.test.js (ohne Abhängigkeiten) */
"use strict";
const IFCLINKS = require("./ifclinks.js");

let fehler = 0, anzahl = 0;
function pruefe(titel, bedingung, detail) {
  anzahl++;
  if (bedingung) console.log("OK      " + titel);
  else { fehler++; console.log("FEHLER  " + titel + (detail !== undefined ? "  -> " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : "")); }
}
function gleich(titel, ist, soll) { pruefe(titel, JSON.stringify(ist) === JSON.stringify(soll), { ist, soll }); }

/* Beispielmodell «Links (mit und ohne link attribut)», Zeilenenden CRLF */
const MODELL = [
  "ISO-10303-21;",
  "HEADER;",
  "FILE_DESCRIPTION(('no view'),'2;1');",
  "FILE_NAME('SMASOE_K_BET_GES.ifc','2026-12-10T07:38:58',('Blaser Joel'),('No Organization',''),'ODA SDAI 25.4','','blas');",
  "FILE_SCHEMA(('IFC4'));",
  "ENDSEC;",
  "",
  "DATA;",
  "#1=IFCPERSON($,'Joel','Blaser',$,$,$,$,$);",
  "#2=IFCORGANIZATION($,'No Organization',$,$,$);",
  "#3=IFCPERSONANDORGANIZATION(#1,#2,$);",
  "#4=IFCAPPLICATION(#2,'2026.1','Allplan','Allplan');",
  "#5=IFCOWNERHISTORY(#3,#4,$,.NOTDEFINED.,$,$,$,1796884738);",
  "#6=IFCUNITASSIGNMENT((#7,#8,#9,#10,#14,#20,#28));",
  "#7=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);",
  "#8=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);",
  "#9=IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.);",
  "#10=IFCSIUNIT(*,.MASSUNIT.,.KILO.,.GRAM.);",
  "#11=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);",
  "#12=IFCMEASUREWITHUNIT(IFCPLANEANGLEMEASURE(0.0174532925199433),#11);",
  "#13=IFCDIMENSIONALEXPONENTS(0,0,0,0,0,0,0);",
  "#14=IFCCONVERSIONBASEDUNIT(#13,.PLANEANGLEUNIT.,'DEGREE',#12);",
  "#15=IFCSIUNIT(*,.POWERUNIT.,$,.WATT.);",
  "#16=IFCSIUNIT(*,.THERMODYNAMICTEMPERATUREUNIT.,$,.KELVIN.);",
  "#17=IFCDERIVEDUNITELEMENT(#15,1);",
  "#18=IFCDERIVEDUNITELEMENT(#16,-1);",
  "#19=IFCDERIVEDUNITELEMENT(#7,-2);",
  "#20=IFCDERIVEDUNIT((#17,#18,#19),.THERMALTRANSMITTANCEUNIT.,$);",
  "#21=IFCSIUNIT(*,.TIMEUNIT.,$,.SECOND.);",
  "#22=IFCDIMENSIONALEXPONENTS(0,0,1,0,0,0,0);",
  "#23=IFCMEASUREWITHUNIT(IFCTIMEMEASURE(3600.),#21);",
  "#24=IFCCONVERSIONBASEDUNIT(#22,.TIMEUNIT.,'hour',#23);",
  "#25=IFCDERIVEDUNITELEMENT(#7,3);",
  "#26=IFCDERIVEDUNITELEMENT(#24,-1);",
  "#27=IFCDERIVEDUNITELEMENT(#7,-1);",
  "#28=IFCDERIVEDUNIT((#25,#26,#27),.VOLUMETRICFLOWRATEUNIT.,$);",
  "#29=IFCCARTESIANPOINT((0.,0.,0.));",
  "#30=IFCAXIS2PLACEMENT3D(#29,$,$);",
  "#31=IFCPROJECT('059$u65tHB0xo8ycCy_4Ua',#5,'Test Zb',$,$,$,$,(#41),#6);",
  "#32=IFCBUILDING('2XvaMIAoj8cQXoCQylBSwb',#5,'Geb\\X\\E4ude',$,$,#35,$,$,.ELEMENT.,$,$,$);",
  "#33=IFCAXIS2PLACEMENT3D(#34,$,$);",
  "#34=IFCCARTESIANPOINT((0.,0.,0.));",
  "#35=IFCLOCALPLACEMENT($,#33);",
  "#36=IFCBUILDINGSTOREY('2Vdey3VcL8$hao$7WwX5I7',#5,'Erdgeschoss',$,$,#39,$,$,.ELEMENT.,0.);",
  "#37=IFCAXIS2PLACEMENT3D(#38,$,$);",
  "#38=IFCCARTESIANPOINT((0.,0.,0.));",
  "#39=IFCLOCALPLACEMENT(#35,#37);",
  "#40=IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#41,$,.MODEL_VIEW.,$);",
  "#41=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-005,#30,$);",
  "#42=IFCAXIS2PLACEMENT3D(#43,$,$);",
  "#43=IFCCARTESIANPOINT((-3.87614583333333,-4.60375,0.));",
  "#44=IFCLOCALPLACEMENT(#39,#42);",
  "#45=IFCPRODUCTDEFINITIONSHAPE('Explicit Shape',$,(#81));",
  "#46=IFCCARTESIANPOINT((0.,0.,0.));",
  "#47=IFCCARTESIANPOINT((4.03757972057519,0.,0.));",
  "#48=IFCCARTESIANPOINT((4.03757972057519,4.03757972057519,0.));",
  "#49=IFCCARTESIANPOINT((0.,4.03757972057519,0.));",
  "#50=IFCCARTESIANPOINT((0.,0.,2.));",
  "#51=IFCCARTESIANPOINT((4.03757972057519,0.,2.));",
  "#52=IFCCARTESIANPOINT((4.03757972057519,4.03757972057519,2.));",
  "#53=IFCCARTESIANPOINT((0.,4.03757972057519,2.));",
  "#54=IFCCLOSEDSHELL((#57,#60,#63,#66,#69,#72));",
  "#55=IFCPOLYLOOP((#49,#46,#47,#48));",
  "#56=IFCFACEOUTERBOUND(#55,.F.);",
  "#57=IFCFACE((#56));",
  "#58=IFCPOLYLOOP((#50,#53,#52,#51));",
  "#59=IFCFACEOUTERBOUND(#58,.F.);",
  "#60=IFCFACE((#59));",
  "#61=IFCPOLYLOOP((#46,#49,#53,#50));",
  "#62=IFCFACEOUTERBOUND(#61,.F.);",
  "#63=IFCFACE((#62));",
  "#64=IFCPOLYLOOP((#47,#46,#50,#51));",
  "#65=IFCFACEOUTERBOUND(#64,.F.);",
  "#66=IFCFACE((#65));",
  "#67=IFCPOLYLOOP((#48,#47,#51,#52));",
  "#68=IFCFACEOUTERBOUND(#67,.F.);",
  "#69=IFCFACE((#68));",
  "#70=IFCPOLYLOOP((#49,#48,#52,#53));",
  "#71=IFCFACEOUTERBOUND(#70,.F.);",
  "#72=IFCFACE((#71));",
  "#73=IFCFACETEDBREP(#54);",
  "#74=IFCCURVESTYLE($,#75,IFCPOSITIVELENGTHMEASURE(0.013),#76,$);",
  "#75=IFCDRAUGHTINGPREDEFINEDCURVEFONT('continuous');",
  "#76=IFCDRAUGHTINGPREDEFINEDCOLOUR('black');",
  "#77=IFCSURFACESTYLERENDERING(#78,0.,IFCNORMALISEDRATIOMEASURE(1.),$,$,IFCNORMALISEDRATIOMEASURE(0.),IFCNORMALISEDRATIOMEASURE(1.),IFCSPECULARROUGHNESS(0.),.PHONG.);",
  "#78=IFCCOLOURRGB($,0.784313725490196,0.784313725490196,0.784313725490196);",
  "#79=IFCSURFACESTYLE('*1',.BOTH.,(#77));",
  "#80=IFCSTYLEDITEM(#73,(#74,#79),$);",
  "#81=IFCSHAPEREPRESENTATION(#40,'Body','Brep',(#73));",
  "#82=IFCCOLUMN('3qojF0RQfDD925fJUBSCdN',#5,'Stuetze',$,$,#44,#45,$,.COLUMN.);",
  "#83=IFCMATERIAL('Ortbeton',$,$);",
  "#84=IFCRELASSOCIATESMATERIAL('0IhtvEcKT4Pw0bbKFWLlv8',#5,$,$,(#82),#83);",
  "#85=IFCPROPERTYSINGLEVALUE('Objektname',$,IFCTEXT('Stuetze'),$);",
  "#86=IFCPROPERTYSINGLEVALUE('Bezeichnung',$,IFCTEXT('Stuetze'),$);",
  "#87=IFCPROPERTYSINGLEVALUE('Material',$,IFCTEXT('Ortbeton'),$);",
  "#88=IFCPROPERTYSINGLEVALUE('Bauteilbezeichnung',$,IFCLABEL('Stuetze'),$);",
  "#89=IFCPROPERTYSINGLEVALUE('Materialtyp',$,IFCLABEL('Ortbeton'),$);",
  "#90=IFCPROPERTYSINGLEVALUE('Status',$,IFCLABEL('Neubau'),$);",
  "#91=IFCPROPERTYSINGLEVALUE('Betonsorte',$,IFCLABEL('Sorte G (T4)'),$);",
  "#92=IFCPROPERTYSINGLEVALUE('Druckfestigkeitsklasse',$,IFCLABEL('C45/55'),$);",
  "#93=IFCPROPERTYSINGLEVALUE('Dokument_1_Name',$,IFCLABEL('SMASOE_K_BEW_SM_Fundament_EL_001.pdf'),$);",
  "#94=IFCPROPERTYSINGLEVALUE('Dokument_1_Link',$,IFCLABEL('https://web.connect.trimble.com/projects/QxZ5_doLGCQ/viewer/2D?id=06XPdiMjjik&version=06XPdiMjjik&type=revisions&etag=06XPdiMjjik'),$);",
  "#95=IFCPROPERTYSINGLEVALUE('Dokument_2_Name',$,IFCLABEL('SMASOE_K_BEW_SM_Fundament_EL_002.pdf'),$);",
  "#96=IFCPROPERTYSINGLEVALUE('Dokument_2_Link',$,IFCLABEL('https://web.connect.trimble.com/projects/QxZ5_doLGCQ/viewer/2D?id=ws7__9pDy1w&version=ws7__9pDy1w&type=revisions&etag=ws7__9pDy1w'),$);",
  "#97=IFCPROPERTYSINGLEVALUE('Dokument_3_Name',$,IFCLABEL('SMASOE_K_BEW_SM_Fundament_EL_004.pdf'),$);",
  "#98=IFCPROPERTYSINGLEVALUE('Dokument_4_Name',$,IFCLABEL('SMASOE_K_BEW_SM_Fundament_EL_005.pdf'),$);",
  "#99=IFCPROPERTYSINGLEVALUE('Dokument_5_Name',$,IFCLABEL('SMASOE_K_BEW_SM_Fundament_EL_006.pdf'),$);",
  "#100=IFCPROPERTYSINGLEVALUE('Dokument_6_Name',$,IFCLABEL('SMASOE_K_BEW_SM_Fundament_EL_007.pdf'),$);",
  "#101=IFCPROPERTYSINGLEVALUE('Allright_Bauteil_ID',$,IFCTEXT('0022ErE0000000002'),$);",
  "#102=IFCPROPERTYSINGLEVALUE('Abrechnungsart',$,IFCTEXT('m\\X\\B3'),$);",
  "#103=IFCPROPERTYSET('3f$$F2g8vE8PUnwyjEZgRB',#5,'AllplanAttributes',$,(#85,#86,#87,#101,#102));",
  "#104=IFCRELDEFINESBYPROPERTIES('0AniRRturE5ROWQcmmOyuK',#5,$,$,(#82),#103);",
  "#105=IFCPROPERTYSET('3LnyseXsH6OgrX9gOM20gE',#5,'CH_01_Uebergeordnet',$,(#88,#89,#90));",
  "#106=IFCRELDEFINESBYPROPERTIES('2s__gRfZL3HQut45zYh31k',#5,$,$,(#82),#105);",
  "#107=IFCPROPERTYSET('11b4PrgQnAuwV7PVgL4tGw',#5,'CH_02_Spezifikation',$,(#91,#92));",
  "#108=IFCRELDEFINESBYPROPERTIES('01TmCzR7j91OwhVEvlogzj',#5,$,$,(#82),#107);",
  "#109=IFCPROPERTYSET('2bouvC41H78vzWoQQsOWjY',#5,'CH_04_Dokumente',$,(#93,#94,#95,#96,#97,#98,#99,#100));",
  "#110=IFCRELDEFINESBYPROPERTIES('3msF22en528eTbRSWzQOkQ',#5,$,$,(#82),#109);",
  "#111=IFCRELCONTAINEDINSPATIALSTRUCTURE('3vPcIcJbj01wa5VNAz3Uco',#5,$,$,(#82),#36);",
  "#112=IFCRELAGGREGATES('3FgWRVK0L3OPxg07vgB_Y2',#5,$,$,#31,(#32));",
  "#113=IFCRELAGGREGATES('39XtftX_j4a9f7Yp9tJJyq',#5,$,$,#32,(#36));",
  "ENDSEC;",
  "",
  "END-ISO-10303-21;"
].join("\r\n");

const M = { pset: "CH_04_Dokumente", name: "Dokument_{n}_Name", link: "Dokument_{n}_Link" };
const linkZu = (name) => "https://example.org/dok/" + encodeURIComponent(name);

/* Kleines Modell mit gegebenem Datenteil */
function modell(zeilen, eol) {
  eol = eol || "\n";
  return ["ISO-10303-21;", "HEADER;", "FILE_DESCRIPTION((''),'2;1');", "FILE_SCHEMA(('IFC4'));", "ENDSEC;", "DATA;"]
    .concat(zeilen, ["ENDSEC;", "END-ISO-10303-21;", ""]).join(eol);
}

/* ---- 1. Beispielmodell ---- */
{
  const s = IFCLINKS.scan(MODELL, M);
  gleich("Beispiel: scan findet 1 PropertySet #109 in Zeile 117", [s.psets.length, s.psets[0].id, s.psets[0].zeile], [1, 109, 117]);
  gleich("Beispiel: 6 Dokumente, Nummern 1–6", s.psets[0].eintraege.map((e) => e.n), [1, 2, 3, 4, 5, 6]);
  gleich("Beispiel: Dokument 1/2 mit Link, 3–6 ohne", s.psets[0].eintraege.map((e) => e.linkId), [94, 96, null, null, null, null]);
  gleich("Beispiel: Namen", s.namen, ["001", "002", "004", "005", "006", "007"].map((x) => "SMASOE_K_BEW_SM_Fundament_EL_" + x + ".pdf"));
  pruefe("Beispiel: vorhandener Link gelesen", /^https:\/\/web\.connect\.trimble\.com\/.*etag=06XPdiMjjik$/.test(s.psets[0].eintraege[0].link));

  const r = IFCLINKS.apply(MODELL, M, linkZu);
  gleich("Beispiel voll: 2 ersetzt, 4 ergänzt, 6 gesetzt", [r.bericht.ersetzt, r.bericht.ergaenzt, r.bericht.gesetzt, r.bericht.unveraendert, r.bericht.fehlend.length, r.bericht.psets], [2, 4, 6, 0, 0, 1]);
  const s2 = IFCLINKS.scan(r.text, M);
  pruefe("Beispiel voll: alle Links gesetzt", s2.psets[0].eintraege.every((e) => e.link === linkZu(e.name)));
  gleich("Beispiel voll: neue Nummern grösser als alle vorhandenen", s2.psets[0].eintraege.slice(2).map((e) => e.linkId), [s.maxId + 1, s.maxId + 2, s.maxId + 3, s.maxId + 4]);
  const n1 = s.maxId + 1;
  pruefe("Beispiel voll: HasProperties direkt hinter dem Namen ergänzt",
    r.text.includes("(#93,#94,#95,#96,#97,#" + n1 + ",#98,#" + (n1 + 1) + ",#99,#" + (n1 + 2) + ",#100,#" + (n1 + 3) + "));"));
  pruefe("Beispiel voll: neue Zeile direkt nach der Namen-Zeile",
    r.text.includes("EL_004.pdf'),$);\r\n#" + n1 + "=IFCPROPERTYSINGLEVALUE('Dokument_3_Link',$,IFCLABEL('" + linkZu("SMASOE_K_BEW_SM_Fundament_EL_004.pdf") + "'),$);\r\n#98="));
  pruefe("Beispiel voll: Zeilenenden bleiben CRLF", !/[^\r]\n/.test(r.text) && r.text.split("\r\n").length === MODELL.split("\r\n").length + 4);
  const v = IFCLINKS.verify(MODELL, r.text, M);
  gleich("Beispiel voll: verify ok", [v.ok, v.geaendert, v.ergaenzt, v.abweichungen], [true, 2, 4, []]);

  const r2 = IFCLINKS.apply(r.text, M, linkZu);
  pruefe("Zweiter Lauf: Text identisch (idempotent)", r2.text === r.text);
  gleich("Zweiter Lauf: 0 gesetzt, 6 unverändert", [r2.bericht.gesetzt, r2.bericht.ersetzt, r2.bericht.ergaenzt, r2.bericht.unveraendert], [0, 0, 0, 6]);
  pruefe("verify(alt, alt) ok", IFCLINKS.verify(MODELL, MODELL, M).ok);

  /* teils fehlend: 001 und 005 bekannt, 002 nicht abgegeben, Rest unbekannt */
  const teil = (name) => /_00[15]\.pdf$/.test(name) ? { link: linkZu(name) } : /_002\.pdf$/.test(name) ? { fehlt: "nichtAbgegeben" } : null;
  const t = IFCLINKS.apply(MODELL, M, teil);
  gleich("Teils fehlend: 1 ersetzt, 1 ergänzt", [t.bericht.ersetzt, t.bericht.ergaenzt, t.bericht.gesetzt], [1, 1, 2]);
  gleich("Teils fehlend: Gründe im Bericht", t.bericht.fehlend.map((f) => f.name.slice(-7, -4) + ":" + f.grund), ["002:nichtAbgegeben", "004:unbekannt", "006:unbekannt", "007:unbekannt"]);
  const st = IFCLINKS.scan(t.text, M).psets[0].eintraege;
  pruefe("Teils fehlend: vorhandener Link von Dokument 2 bleibt stehen", st[1].link === s.psets[0].eintraege[1].link && t.bericht.fehlend[0].link === st[1].link);
  gleich("Teils fehlend: nur Dokument 4 ergänzt", st.map((e) => e.linkId !== null), [true, true, false, true, false, false]);
  pruefe("Teils fehlend: verify ok", IFCLINKS.verify(MODELL, t.text, M).ok);

  const leer = IFCLINKS.apply(MODELL, M, () => null);
  pruefe("Kein Link bekannt: Text unverändert, 6 fehlend", leer.text === MODELL && leer.bericht.fehlend.length === 6 && leer.bericht.gesetzt === 0);

  /* lookup als Map und als Objekt */
  const karte = new Map(s.namen.map((n) => [n, linkZu(n)])), objekt = {};
  s.namen.forEach((n) => { objekt[n] = { link: linkZu(n) }; });
  pruefe("lookup als Map / Objekt liefert dasselbe", IFCLINKS.apply(MODELL, M, karte).text === r.text && IFCLINKS.apply(MODELL, M, objekt).text === r.text);

  /* fremde Änderungen */
  const fremd = (titel, text) => {
    const w = IFCLINKS.verify(MODELL, text, M);
    pruefe("verify erkennt: " + titel, !w.ok && w.abweichungen.length > 0, w);
  };
  fremd("geänderter Dokumentname", r.text.replace("EL_004.pdf", "EL_044.pdf"));
  fremd("geändertes fremdes Merkmal", r.text.replace("'Allplan'", "'Anders'"));
  fremd("gelöschte Zeile", r.text.replace(/#12=[^\r]*\r\n/, ""));
  fremd("geändertes Zeilenende", r.text.replace("ENDSEC;\r\n", "ENDSEC;\n"));
  fremd("zusätzliche fremde Entität", r.text.replace("#98=", "#9999=IFCLABEL('x');\r\n#98="));
  fremd("umbenanntes Link-Merkmal", r.text.replace("'Dokument_1_Link'", "'Dokument_9_Link'"));
  fremd("neuer Verweis in fremder Liste", r.text.replace("(#7,#8,", "(#7,#" + n1 + ",#8,"));
  fremd("geänderte Kopfzeile", r.text.replace("FILE_SCHEMA(('IFC4'))", "FILE_SCHEMA(('IFC2X3'))"));
  const wz = IFCLINKS.verify(MODELL, r.text.replace("EL_004.pdf", "EL_044.pdf"), M);
  pruefe("verify nennt die Zeile der fremden Änderung", wz.abweichungen[0].art === "fremd" && wz.abweichungen[0].zeileAlt === 105, wz);
}

/* ---- 2. Zeichenkodierung ---- */
{
  const proben = ["Müller's Plan_Ü.pdf", "a\\b", "Straße – «Plan» €", "日本語.pdf", "x😀y", "Zeile\nUmbruch", "';)"];
  pruefe("kodieren/dekodieren: Rundlauf", proben.every((p) => IFCLINKS.dekodieren(IFCLINKS.kodieren(p)) === p));
  pruefe("kodieren: nur ASCII", proben.every((p) => /^[\x20-\x7E]*$/.test(IFCLINKS.kodieren(p))));
  gleich("kodieren: Apostroph, Backslash, \\X\\, \\X2\\, \\X4\\",
    [IFCLINKS.kodieren("O'B"), IFCLINKS.kodieren("a\\b"), IFCLINKS.kodieren("Tür"), IFCLINKS.kodieren("a–€b"), IFCLINKS.kodieren("😀")],
    ["O''B", "a\\\\b", "T\\X\\FCr", "a\\X2\\201320AC\\X0\\b", "\\X4\\0001F600\\X0\\"]);
  gleich("dekodieren: \\S\\ und \\X2\\", [IFCLINKS.dekodieren("T\\S\\|r"), IFCLINKS.dekodieren("\\X2\\00FC00E4\\X0\\x")], ["Tür", "üäx"]);

  const name = "Müller's Plan (Ä;Ö).pdf", link = "https://example.org/d?q='ü'&p=a\\b;c)";
  const txt = modell([
    "#1=IFCPROPERTYSINGLEVALUE('Dokument_1_Name',$,IFCLABEL('M\\X\\FCller''s Plan (\\X2\\00C4\\X0\\;\\S\\V).pdf'),$);",
    "#2=IFCPROPERTYSINGLEVALUE('Dokument_2_Name',$,IFCLABEL('Roh_äöü.pdf'),$);",
    "#3=IFCPROPERTYSINGLEVALUE('Dokument_2_Link',$,IFCLABEL('alt;'')'),$);",
    "#4=IFCPROPERTYSET('g',$,'CH_04_Dokumente',$,(#1,#2,#3));"
  ]);
  const s = IFCLINKS.scan(txt, M);
  gleich("Umlaute/Apostroph: Namen dekodiert", s.namen, [name, "Roh_äöü.pdf"]);
  gleich("Umlaute/Apostroph: Link mit ; und ) gelesen", s.psets[0].eintraege[1].link, "alt;')");
  const gefragt = [];
  const r = IFCLINKS.apply(txt, M, (n) => { gefragt.push(n); return link; });
  gleich("Umlaute/Apostroph: lookup erhält dekodierte Namen", gefragt, [name, "Roh_äöü.pdf"]);
  const s2 = IFCLINKS.scan(r.text, M);
  pruefe("Umlaute/Apostroph: Link kodiert geschrieben und wieder gelesen",
    s2.psets[0].eintraege.every((e) => e.link === link) && r.text.includes("IFCLABEL('https://example.org/d?q=''\\X\\FC''&p=a\\\\b;c)')"));
  pruefe("Umlaute/Apostroph: verify ok, zweiter Lauf identisch", IFCLINKS.verify(txt, r.text, M).ok && IFCLINKS.apply(r.text, M, () => link).text === r.text);

  /* lange Links -> IFCTEXT */
  const lang = "https://example.org/" + "x".repeat(300);
  const rl = IFCLINKS.apply(txt, M, () => lang);
  pruefe("Link > 255 Zeichen: IFCTEXT (neu und ersetzt)", (rl.text.match(/IFCTEXT\('https/g) || []).length === 2 && !/IFCLABEL\('https/.test(rl.text));
  pruefe("Link > 255 Zeichen: verify ok", IFCLINKS.verify(txt, rl.text, M).ok);
  pruefe("Link mit genau 255 Zeichen: IFCLABEL", /IFCLABEL\('h{255}'\)/.test(IFCLINKS.apply(txt, M, () => "h".repeat(255)).text));
}

/* ---- 3. Geteilte PropertySets und Merkmale ---- */
{
  const txt = modell([
    "#1=IFCWALL('w1',$,'Wand 1',$,$,$,$,$,$);",
    "#2=IFCWALL('w2',$,'Wand 2',$,$,$,$,$,$);",
    "#10=IFCPROPERTYSINGLEVALUE('Dokument_1_Name',$,IFCLABEL('A.pdf'),$);",
    "#11=IFCPROPERTYSINGLEVALUE('Dokument_1_Link',$,IFCLABEL('alt'),$);",
    "#12=IFCPROPERTYSINGLEVALUE('Dokument_7_Name',$,IFCLABEL('B.pdf'),$);",
    "#20=IFCPROPERTYSET('p1',$,'CH_04_Dokumente',$,(#10,#11,#12));",
    "#21=IFCRELDEFINESBYPROPERTIES('r1',$,$,$,(#1,#2),#20);",
    "#22=IFCRELDEFINESBYPROPERTIES('r2',$,$,$,(#2),#20);",
    "#30=IFCPROPERTYSET('p2',$,'CH_04_Dokumente',$,(#12,#10,#11));",
    "#31=IFCRELDEFINESBYPROPERTIES('r3',$,$,$,(#1),#30);",
    "#40=IFCPROPERTYSINGLEVALUE('Dokument_1_Link',$,IFCLABEL('fremd'),$);",
    "#41=IFCPROPERTYSINGLEVALUE('Dokument_1_Name',$,IFCLABEL('A.pdf'),$);",
    "#42=IFCPROPERTYSET('p3',$,'Anderes_Pset',$,(#41,#40));"
  ]);
  const r = IFCLINKS.apply(txt, M, (n) => "L:" + n);
  gleich("Geteilt: jedes Merkmal nur einmal (1 ersetzt, 1 ergänzt, 2 PropertySets)", [r.bericht.ersetzt, r.bericht.ergaenzt, r.bericht.psets, r.bericht.warnungen.length], [1, 1, 2, 0]);
  pruefe("Geteilt: ein neues Merkmal #43, in beiden Listen hinter #12",
    (r.text.match(/#43=IFCPROPERTYSINGLEVALUE\('Dokument_7_Link',\$,IFCLABEL\('L:B\.pdf'\),\$\);/g) || []).length === 1 &&
    r.text.includes("(#10,#11,#12,#43));") && r.text.includes("(#12,#43,#10,#11));"));
  pruefe("Geteilt: Lücke in der Nummerierung (1, 7) verarbeitet", IFCLINKS.scan(r.text, M).psets.every((p) => p.eintraege.every((e) => e.link === "L:" + e.name)));
  pruefe("Geteilt: fremdes PropertySet und Beziehungen unberührt",
    r.text.includes("IFCLABEL('fremd')") && r.text.includes("(#41,#40));") && r.text.includes("(#1,#2),#20);"));
  pruefe("Geteilt: verify ok, zweiter Lauf identisch", IFCLINKS.verify(txt, r.text, M).ok && IFCLINKS.apply(r.text, M, (n) => "L:" + n).text === r.text);
  pruefe("verify erkennt geändertes Link-Merkmal ausserhalb des Muster-PropertySets", !IFCLINKS.verify(txt, r.text.replace("'fremd'", "'x'"), M).ok);
}

/* ---- 4. Mehrzeilige Entitäten, Kommentare, mehrere Anweisungen je Zeile ---- */
{
  const txt = modell([
    "/* Kommentar mit ; und ' und #999999 */",
    "#5 = IFCPROPERTYSINGLEVALUE(",
    "   'Dokument_1_Name' , $ ,",
    "   IFCLABEL( 'Plan;).pdf' ) ,",
    "   $ ) ;",
    "#6=IFCPROPERTYSINGLEVALUE('Dokument_2_Name',$,IFCLABEL('Zwei.pdf'),$);#7=IFCPROPERTYSINGLEVALUE('Dokument_2_Link',",
    "  $,IFCLABEL('alt",
    "er Link'),$);",
    "#8=IFCPROPERTYSINGLEVALUE('Dokument_3_Name',$,IFCLABEL('Drei.pdf'),$);#9=IFCLABEL('x');",
    "#10=IFCPROPERTYSET('g',$,",
    "  'CH_04_Dokumente',$,",
    "  ( #5 ,",
    "    #6, #7,#8 )",
    ");"
  ], "\r\n");
  const s = IFCLINKS.scan(txt, M);
  gleich("Mehrzeilig: Einträge gelesen", s.psets[0].eintraege.map((e) => [e.n, e.name, e.nameId, e.linkId]), [[1, "Plan;).pdf", 5, null], [2, "Zwei.pdf", 6, 7], [3, "Drei.pdf", 8, null]]);
  gleich("Mehrzeilig: Kommentar zählt nicht für die grösste Nummer, Zeile des PropertySets", [s.maxId, s.psets[0].zeile], [10, 16]);
  const r = IFCLINKS.apply(txt, M, (n) => "L:" + n);
  gleich("Mehrzeilig: 1 ersetzt, 2 ergänzt", [r.bericht.ersetzt, r.bericht.ergaenzt], [1, 2]);
  pruefe("Mehrzeilig: neue Zeile nach dem Ende der mehrzeiligen Entität", r.text.includes("   $ ) ;\r\n#11=IFCPROPERTYSINGLEVALUE('Dokument_1_Link',$,IFCLABEL('L:Plan;).pdf'),$);\r\n#6="));
  pruefe("Mehrzeilig: Einfügen mitten in der Zeile, Rest der Zeile bleibt", r.text.includes("IFCLABEL('Drei.pdf'),$);\r\n#12=IFCPROPERTYSINGLEVALUE('Dokument_3_Link',$,IFCLABEL('L:Drei.pdf'),$);#9=IFCLABEL('x');\r\n"));
  pruefe("Mehrzeilig: Liste behält ihre Form", r.text.includes("  ( #5,#11 ,\r\n    #6, #7,#8,#12 )\r\n);"));
  pruefe("Mehrzeilig: mehrzeiliger Wert ersetzt", r.text.includes("#7=IFCPROPERTYSINGLEVALUE('Dokument_2_Link',\r\n  $,IFCLABEL('L:Zwei.pdf'),$);"));
  pruefe("Mehrzeilig: verify ok, zweiter Lauf identisch", IFCLINKS.verify(txt, r.text, M).ok && IFCLINKS.apply(r.text, M, (n) => "L:" + n).text === r.text);
}

/* ---- 5. Anderes Muster ---- */
{
  const M2 = { pset: "Docs", name: "dok_{n}_name", link: "dok_{n}_link" };
  const txt = modell([
    "#1=IFCPROPERTYSINGLEVALUE('dok_01_name',$,IFCTEXT('a.pdf'),$);",
    "#2=IFCPROPERTYSINGLEVALUE('dok_1_link',$,$,$);",
    "#3=IFCPROPERTYSINGLEVALUE('dok_12_name',$,IFCLABEL('b.pdf'),$);",
    "#4=IFCPROPERTYSINGLEVALUE('Dok_13_Name',$,IFCLABEL('gross.pdf'),$);",
    "#5=IFCPROPERTYSINGLEVALUE('dok_14_name_x',$,IFCLABEL('zusatz.pdf'),$);",
    "#6=IFCPROPERTYSINGLEVALUE('dok_15_name',$,$,$);",
    "#7=IFCPROPERTYSET('g',$,'Docs',$,(#1,#2,#3,#4,#5,#6));",
    "#8=IFCPROPERTYSINGLEVALUE('dok_1_name',$,IFCLABEL('c.pdf'),$);",
    "#9=IFCPROPERTYSET('g',$,'docs',$,(#8));",
    "#10=IFCPROPERTYSINGLEVALUE('Dokument_1_Name',$,IFCLABEL('d.pdf'),$);",
    "#11=IFCPROPERTYSET('g',$,'CH_04_Dokumente',$,(#10));"
  ]);
  const s = IFCLINKS.scan(txt, M2);
  gleich("Anderes Muster: nur exakt passende Namen (Gross-/Kleinschreibung)", [s.psets.length, s.namen], [1, ["a.pdf", "b.pdf"]]);
  gleich("Anderes Muster: 'dok_01_name' gehört zu 'dok_1_link'", s.psets[0].eintraege.map((e) => [e.n, e.linkId, e.link]), [[1, 2, null], [12, null, null]]);
  const r = IFCLINKS.apply(txt, M2, (n) => "L:" + n);
  gleich("Anderes Muster: 1 ersetzt, 1 ergänzt", [r.bericht.ersetzt, r.bericht.ergaenzt], [1, 1]);
  pruefe("Anderes Muster: leerer Wert ($) ersetzt, neues Merkmal 'dok_12_link'",
    r.text.includes("#2=IFCPROPERTYSINGLEVALUE('dok_1_link',$,IFCLABEL('L:a.pdf'),$);") &&
    r.text.includes("#12=IFCPROPERTYSINGLEVALUE('dok_12_link',$,IFCLABEL('L:b.pdf'),$);") && r.text.includes("(#1,#2,#3,#12,#4,#5,#6));"));
  pruefe("Anderes Muster: 'docs' und Standard-PropertySet unberührt", r.text.includes("(#8));") && r.text.includes("(#10));"));
  pruefe("Anderes Muster: verify ok", IFCLINKS.verify(txt, r.text, M2).ok);
  pruefe("Standardmuster ohne Angabe", IFCLINKS.scan(txt).namen.join() === "d.pdf" && IFCLINKS.apply(txt, null, () => "L").bericht.ergaenzt === 1);
}

/* ---- 6. Grosse synthetische Datei ---- */
{
  const zeilen = [];
  let id = 1;
  const bloecke = 2000;
  for (let b = 0; b < bloecke; b++) {
    for (let k = 0; k < 90; k++) zeilen.push("#" + id++ + "=IFCCARTESIANPOINT((" + b + ".5," + k + ".25,0.));");
    const ids = [];
    for (let d = 1; d <= 3; d++) {
      ids.push(id); zeilen.push("#" + id++ + "=IFCPROPERTYSINGLEVALUE('Dokument_" + d + "_Name',$,IFCLABEL('Plan_" + b + "_" + d + ".pdf'),$);");
      if (d === 1) { ids.push(id); zeilen.push("#" + id++ + "=IFCPROPERTYSINGLEVALUE('Dokument_1_Link',$,IFCLABEL('alt'),$);"); }
    }
    for (let k = 0; k < 4; k++) zeilen.push("#" + id++ + "=IFCPROPERTYSINGLEVALUE('Bemerkung',$,IFCTEXT('Text mit ; und '' und )'),$);");
    zeilen.push("#" + id++ + "=IFCPROPERTYSET('g" + b + "',#1,'CH_04_Dokumente',$,(#" + ids.join(",#") + "));");
    zeilen.push("#" + id + "=IFCRELDEFINESBYPROPERTIES('r" + b + "',#1,$,$,(#1),#" + (id - 1) + ");"); id++;
  }
  const txt = modell(zeilen, "\r\n");
  const mb = (txt.length / 1048576).toFixed(1);
  const t0 = Date.now();
  const r = IFCLINKS.apply(txt, M, (n) => "https://example.org/" + n);
  const t1 = Date.now();
  const v = IFCLINKS.verify(txt, r.text, M);
  const t2 = Date.now();
  gleich("Gross (" + zeilen.length + " Zeilen, " + mb + " MB): Bericht", [r.bericht.psets, r.bericht.ersetzt, r.bericht.ergaenzt, r.bericht.fehlend.length], [bloecke, bloecke, 2 * bloecke, 0]);
  pruefe("Gross: verify ok", v.ok && v.ergaenzt === 2 * bloecke && v.geaendert === bloecke, v.abweichungen.slice(0, 2));
  pruefe("Gross: apply in " + (t1 - t0) + " ms, verify in " + (t2 - t1) + " ms (Grenze je 5000 ms)", t1 - t0 < 5000 && t2 - t1 < 5000);
  pruefe("Gross: zweiter Lauf identisch", IFCLINKS.apply(r.text, M, (n) => "https://example.org/" + n).text === r.text);
}

console.log("\n" + (fehler ? "FEHLER: " + fehler + " von " + anzahl + " Prüfungen fehlgeschlagen" : "ALLE " + anzahl + " PRÜFUNGEN OK"));
process.exit(fehler ? 1 : 0);
