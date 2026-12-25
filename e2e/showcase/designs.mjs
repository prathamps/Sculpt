const PALETTE = {
	paper: "#f3eee6",
	sand: "#e6dccd",
	clay: "#b8623c",
	clayDeep: "#8f4526",
	sage: "#8a9a82",
	ink: "#23211e",
	smoke: "#6f6a62",
}

const BASE_STYLE = `
	* { box-sizing: border-box; margin: 0; padding: 0; }
	html, body { width: 100%; height: 100%; }
	body {
		font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif;
		color: ${PALETTE.ink};
		background: ${PALETTE.paper};
		-webkit-font-smoothing: antialiased;
	}
	.serif { font-family: Georgia, "Times New Roman", serif; font-weight: 400; }
	.eyebrow { font-size: 15px; letter-spacing: 0.32em; text-transform: uppercase; color: ${PALETTE.smoke}; }
	.mark { font-family: Georgia, serif; font-size: 26px; letter-spacing: 0.42em; text-transform: uppercase; }
`

const pendantLamp = ({ glow = 1, swing = 0, scale = 1 } = {}) => `
	<svg viewBox="0 0 600 900" width="${600 * scale}" height="${900 * scale}" xmlns="http://www.w3.org/2000/svg">
		<defs>
			<radialGradient id="glow" cx="50%" cy="0%" r="75%">
				<stop offset="0%" stop-color="#ffe7b8" stop-opacity="${0.9 * glow}"/>
				<stop offset="45%" stop-color="#ffd896" stop-opacity="${0.32 * glow}"/>
				<stop offset="100%" stop-color="#ffd896" stop-opacity="0"/>
			</radialGradient>
			<linearGradient id="shade" x1="0" y1="0" x2="1" y2="0">
				<stop offset="0%" stop-color="${PALETTE.clayDeep}"/>
				<stop offset="38%" stop-color="${PALETTE.clay}"/>
				<stop offset="72%" stop-color="#c9774f"/>
				<stop offset="100%" stop-color="${PALETTE.clayDeep}"/>
			</linearGradient>
			<linearGradient id="inner" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0%" stop-color="#f6d9a4"/>
				<stop offset="100%" stop-color="#e9b877"/>
			</linearGradient>
		</defs>
		<g transform="rotate(${swing} 300 0)">
			<rect x="298.5" y="0" width="3" height="330" fill="${PALETTE.ink}"/>
			<rect x="282" y="318" width="36" height="26" rx="6" fill="${PALETTE.ink}"/>
			<path d="M300 340 C 170 346 92 440 84 548 L 516 548 C 508 440 430 346 300 340 Z" fill="url(#shade)"/>
			<ellipse cx="300" cy="548" rx="216" ry="26" fill="url(#inner)"/>
			<ellipse cx="300" cy="548" rx="216" ry="26" fill="none" stroke="${PALETTE.clayDeep}" stroke-width="3"/>
			<circle cx="300" cy="556" r="20" fill="#fff4d6" opacity="${0.55 + 0.45 * glow}"/>
			<path d="M84 548 L -40 900 L 640 900 L 516 548 Z" fill="url(#glow)"/>
		</g>
	</svg>
`

const page = (width, height, style, body) => ({
	width,
	height,
	html: `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_STYLE}${style}</style></head><body>${body}</body></html>`,
})

export const campaignHero = () =>
	page(
		1920,
		1200,
		`
		.frame { position: relative; width: 1920px; height: 1200px; overflow: hidden; }
		.arch { position: absolute; right: 150px; top: 0; width: 760px; height: 1200px; background: ${PALETTE.sand}; border-radius: 0 0 380px 380px; }
		.lamp { position: absolute; right: 230px; top: 0; }
		.copy { position: absolute; left: 150px; top: 300px; width: 760px; }
		h1 { font-size: 118px; line-height: 1.02; letter-spacing: -0.02em; margin: 34px 0 40px; }
		p.lead { font-size: 30px; line-height: 1.5; color: ${PALETTE.smoke}; max-width: 620px; }
		.cta { display: inline-block; margin-top: 56px; padding: 22px 44px; border-radius: 999px; background: ${PALETTE.ink}; color: ${PALETTE.paper}; font-size: 22px; letter-spacing: 0.04em; }
		.mark { position: absolute; left: 150px; top: 96px; }
		.price { position: absolute; left: 150px; bottom: 96px; font-size: 20px; color: ${PALETTE.smoke}; letter-spacing: 0.08em; }
		`,
		`<div class="frame">
			<div class="arch"></div>
			<div class="lamp">${pendantLamp({ scale: 1 })}</div>
			<div class="mark">Halden</div>
			<div class="copy">
				<div class="eyebrow">The Arc pendant · Autumn collection</div>
				<h1 class="serif">Light, shaped<br>by hand.</h1>
				<p class="lead">Stoneware shades thrown in small batches, glazed in three earth tones and wired to last a lifetime.</p>
				<span class="cta">Explore the collection</span>
			</div>
			<div class="price">From €240 · Ships across Europe</div>
		</div>`
	)

export const packagingSleeve = () =>
	page(
		1600,
		1200,
		`
		body { background: #dcd3c4; }
		.table { width: 1600px; height: 1200px; display: flex; align-items: center; justify-content: center; gap: 70px; }
		.panel { background: ${PALETTE.paper}; box-shadow: 0 30px 60px rgba(35,33,30,0.18); position: relative; }
		.front { width: 620px; height: 820px; padding: 70px; }
		.side { width: 220px; height: 820px; background: ${PALETTE.clay}; color: ${PALETTE.paper}; padding: 50px 0; display: flex; align-items: center; justify-content: center; }
		.side span { writing-mode: vertical-rl; font-family: Georgia, serif; font-size: 34px; letter-spacing: 0.5em; text-transform: uppercase; }
		.back { width: 460px; height: 820px; padding: 60px; }
		.front h2 { font-size: 76px; line-height: 1.04; margin-top: 26px; }
		.lampbox { position: absolute; right: 30px; bottom: 0; }
		.spec { margin-top: 40px; font-size: 19px; line-height: 2; color: ${PALETTE.smoke}; border-top: 1px solid ${PALETTE.sand}; padding-top: 30px; }
		.swatches { display: flex; gap: 14px; margin-top: 36px; }
		.swatches i { width: 54px; height: 54px; border-radius: 50%; display: block; }
		`,
		`<div class="table">
			<div class="panel back">
				<div class="eyebrow">In the box</div>
				<div class="spec">Stoneware shade, 38 cm<br>Braided cord, 2 m<br>Ceiling canopy and fixings<br>E27 warm LED bulb<br>Care guide</div>
				<div class="eyebrow" style="margin-top:60px">Glazes</div>
				<div class="swatches"><i style="background:${PALETTE.clay}"></i><i style="background:${PALETTE.sage}"></i><i style="background:${PALETTE.ink}"></i></div>
			</div>
			<div class="panel side"><span>Halden · Arc</span></div>
			<div class="panel front">
				<div class="mark">Halden</div>
				<h2 class="serif">Arc<br>pendant</h2>
				<div class="eyebrow" style="margin-top:26px">Terracotta glaze · No. 03</div>
				<div class="lampbox">${pendantLamp({ scale: 0.62, glow: 0.5 })}</div>
			</div>
		</div>`
	)

export const catalogueSpread = () =>
	page(
		1800,
		1200,
		`
		.spread { width: 1800px; height: 1200px; display: grid; grid-template-columns: 1fr 1fr; }
		.left { background: ${PALETTE.ink}; color: ${PALETTE.paper}; position: relative; overflow: hidden; }
		.left .lamp { position: absolute; left: 150px; top: 0; }
		.right { padding: 130px 120px; }
		.right h2 { font-size: 84px; line-height: 1.05; margin: 28px 0 44px; }
		.right p { font-size: 25px; line-height: 1.65; color: ${PALETTE.smoke}; margin-bottom: 26px; }
		.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 26px; margin-top: 60px; }
		.grid div { border-top: 2px solid ${PALETTE.ink}; padding-top: 18px; font-size: 19px; line-height: 1.6; }
		.grid b { display: block; font-family: Georgia, serif; font-weight: 400; font-size: 34px; margin-bottom: 6px; }
		.folio { position: absolute; left: 60px; bottom: 50px; font-size: 16px; letter-spacing: 0.3em; color: #a39c90; }
		`,
		`<div class="spread">
			<div class="left"><div class="lamp">${pendantLamp({ scale: 1 })}</div><div class="folio">HALDEN · 14</div></div>
			<div class="right">
				<div class="eyebrow">Autumn catalogue</div>
				<h2 class="serif">Made slowly,<br>in small batches</h2>
				<p>Each Arc shade is thrown on the wheel in our Aarhus workshop, then dried for nine days before its first firing.</p>
				<p>The matte glaze softens the light and gives every piece a slightly different surface.</p>
				<div class="grid">
					<div><b>38 cm</b>Shade diameter</div>
					<div><b>2 m</b>Adjustable cord</div>
					<div><b>3</b>Earth-tone glazes</div>
				</div>
			</div>
		</div>`
	)

export const teaserFrame = () =>
	page(
		1280,
		720,
		`
		body { background: ${PALETTE.ink}; overflow: hidden; }
		.stage { position: relative; width: 1280px; height: 720px; overflow: hidden; background: radial-gradient(120% 90% at 68% 0%, #3a352f 0%, ${PALETTE.ink} 62%); }
		.lamp { position: absolute; left: 640px; top: 0; transform-origin: 50% 0; }
		.copy { position: absolute; left: 96px; top: 250px; color: ${PALETTE.paper}; }
		.copy .eyebrow { color: #b3aa9c; }
		.copy h1 { font-size: 78px; line-height: 1.04; margin-top: 22px; letter-spacing: -0.01em; }
		.copy p { font-size: 24px; margin-top: 24px; color: #cfc6b8; }
		.mark { position: absolute; left: 96px; top: 64px; color: ${PALETTE.paper}; font-size: 20px; }
		`,
		`<div class="stage">
			<div class="lamp" id="lamp"></div>
			<div class="mark" id="mark">Halden</div>
			<div class="copy">
				<div class="eyebrow" id="eyebrow">Introducing</div>
				<h1 class="serif" id="title">The Arc pendant</h1>
				<p id="line">Stoneware light, shaped by hand.</p>
			</div>
		</div>
		<script>
			const lamp = (${pendantLamp.toString()})
			const ease = (x) => x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(1 - x, 3)
			const reveal = (id, t, start, length) => {
				const amount = ease((t - start) / length)
				const node = document.getElementById(id)
				node.style.opacity = amount
				node.style.transform = "translateY(" + (1 - amount) * 18 + "px)"
			}
			const PALETTE = ${JSON.stringify(PALETTE)}
			window.setTime = (t) => {
				const glow = ease((t - 1.2) / 1.6)
				const swing = Math.sin(t * 1.3) * 2.2 * Math.max(0, 1 - t / 7)
				document.getElementById("lamp").innerHTML = lamp({ glow, swing, scale: 0.86 })
				document.getElementById("lamp").style.opacity = ease(t / 1.2)
				reveal("mark", t, 0.4, 0.8)
				reveal("eyebrow", t, 2.4, 0.7)
				reveal("title", t, 2.8, 0.9)
				reveal("line", t, 3.6, 0.9)
			}
			window.setTime(0)
		</script>`
	)

const guidelinePage = (inner) => `<section class="sheet">${inner}<footer>Halden brand guidelines · Autumn 2026</footer></section>`

export const brandGuidelines = () =>
	page(
		1123,
		794,
		`
		@page { size: 1123px 794px; margin: 0; }
		.sheet { width: 1123px; height: 794px; padding: 76px 84px; position: relative; page-break-after: always; overflow: hidden; }
		.sheet footer { position: absolute; left: 84px; bottom: 40px; font-size: 11px; letter-spacing: 0.24em; text-transform: uppercase; color: ${PALETTE.smoke}; }
		.cover { background: ${PALETTE.ink}; color: ${PALETTE.paper}; }
		.cover footer { color: #a39c90; }
		.cover h1 { font-size: 88px; line-height: 1.02; margin-top: 150px; }
		.cover .lamp { position: absolute; right: 90px; top: 0; }
		h2 { font-size: 46px; margin: 14px 0 34px; }
		.swatches { display: grid; grid-template-columns: repeat(5, 1fr); gap: 18px; }
		.swatch { height: 300px; border-radius: 10px; padding: 18px; display: flex; flex-direction: column; justify-content: flex-end; font-size: 14px; line-height: 1.5; }
		.note { margin-top: 34px; font-size: 17px; line-height: 1.7; color: ${PALETTE.smoke}; max-width: 720px; }
		.type { display: grid; grid-template-columns: 1.2fr 1fr; gap: 60px; }
		.type .sample { font-size: 108px; line-height: 1; }
		.type .row { border-top: 1px solid ${PALETTE.sand}; padding: 16px 0; font-size: 16px; display: flex; justify-content: space-between; color: ${PALETTE.smoke}; }
		.type .row b { color: ${PALETTE.ink}; font-weight: 600; }
		`,
		[
			guidelinePage(`<div class="mark">Halden</div><h1 class="serif">Brand<br>guidelines</h1><div class="eyebrow" style="margin-top:28px;color:#b3aa9c">Version 2 · Arc launch</div><div class="lamp">${pendantLamp({ scale: 0.72 })}</div>`).replace('class="sheet"', 'class="sheet cover"'),
			guidelinePage(`<div class="eyebrow">02 · Colour</div><h2 class="serif">Five earth tones</h2>
				<div class="swatches">
					<div class="swatch" style="background:${PALETTE.paper};border:1px solid ${PALETTE.sand}"><b>Paper</b>${PALETTE.paper}</div>
					<div class="swatch" style="background:${PALETTE.sand}"><b>Sand</b>${PALETTE.sand}</div>
					<div class="swatch" style="background:${PALETTE.clay};color:${PALETTE.paper}"><b>Clay</b>${PALETTE.clay}</div>
					<div class="swatch" style="background:${PALETTE.sage};color:${PALETTE.paper}"><b>Sage</b>${PALETTE.sage}</div>
					<div class="swatch" style="background:${PALETTE.ink};color:${PALETTE.paper}"><b>Ink</b>${PALETTE.ink}</div>
				</div>
				<p class="note">Paper carries most layouts. Clay is the single accent and never covers more than a fifth of a page. Ink is for type and for full-bleed photography pages.</p>`),
			guidelinePage(`<div class="eyebrow">03 · Typography</div><h2 class="serif">Two voices</h2>
				<div class="type">
					<div><div class="sample serif">Aa</div><p class="note">Headlines are set in a classical serif, sentence case, with tight leading. Never in capitals.</p></div>
					<div>
						<div class="row"><b>Display</b><span>Serif · 88 / 90</span></div>
						<div class="row"><b>Heading</b><span>Serif · 46 / 52</span></div>
						<div class="row"><b>Body</b><span>Sans · 17 / 29</span></div>
						<div class="row"><b>Label</b><span>Sans caps · 11 · tracked 240</span></div>
						<div class="row"><b>Wordmark</b><span>Serif caps · tracked 420</span></div>
					</div>
				</div>`),
		].join("")
	)
