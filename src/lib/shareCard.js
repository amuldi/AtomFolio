// Pure Canvas PNG renderer for AtomFolio portfolio share cards (9:16 Story & 1:1 Square).
// Zero external dependencies; renders the orbital atom, portfolio return, and top weights with
// optional amount hiding so users can share their portfolio safely on Instagram / X / KakaoTalk.

const CARD_SIZES = {
  story: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
};

const UP_COLOR = '#f47272';
const DOWN_COLOR = '#70b4ff';
const NEUTRAL_COLOR = '#e8e8ee';
const GOLD_COLOR = '#f2c87a';

export function buildShareCardModel({
  portfolioName = '',
  analyticsSummary = null,
  totalValueText = '',
  hideAmounts = true,
  language = 'ko',
}) {
  const en = language === 'en';
  const totals = analyticsSummary?.totals ?? {};
  const topHoldings = (analyticsSummary?.concentration?.topHoldings ?? [])
    .slice(0, 6)
    .map((holding) => ({
      label: String(holding.label ?? holding.code ?? '').trim() || (en ? 'Holding' : '종목'),
      code: String(holding.code ?? '').trim(),
      weightPercent: Number.isFinite(Number(holding.weightPercent))
        ? Number(holding.weightPercent)
        : 0,
      returnRate: Number.isFinite(Number(holding.returnRate)) ? Number(holding.returnRate) : null,
    }));

  const returnRate = Number.isFinite(Number(totals.totalReturnRate))
    ? Number(totals.totalReturnRate)
    : null;
  const holdingsCount = Number(totals.holdingsCount ?? topHoldings.length) || topHoldings.length;
  const top3Share = topHoldings
    .slice(0, 3)
    .reduce((sum, item) => sum + (Number.isFinite(item.weightPercent) ? item.weightPercent : 0), 0);

  return {
    title:
      String(portfolioName ?? '').trim() || (en ? 'My Portfolio' : '내 포트폴리오'),
    returnRate,
    totalValueText: hideAmounts ? '' : String(totalValueText ?? '').trim(),
    hideAmounts: Boolean(hideAmounts),
    holdingsCount,
    top3Share,
    holdings: topHoldings,
    dateLabel: new Date().toISOString().slice(0, 10),
    language: en ? 'en' : 'ko',
  };
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function formatSignedPct(value) {
  if (!Number.isFinite(value)) return '—';
  const arrow = value > 0.005 ? '▲ ' : value < -0.005 ? '▼ ' : '';
  const digits = Math.abs(value) >= 10 ? 1 : 2;
  return `${arrow}${Math.abs(value).toFixed(digits)}%`;
}

function colorForReturn(value) {
  if (!Number.isFinite(value) || Math.abs(value) < 0.005) return NEUTRAL_COLOR;
  return value > 0 ? UP_COLOR : DOWN_COLOR;
}

function truncateText(ctx, text, maxWidth) {
  const str = String(text ?? '');
  if (ctx.measureText(str).width <= maxWidth) return str;
  let end = str.length;
  while (end > 1 && ctx.measureText(`${str.slice(0, end)}…`).width > maxWidth) {
    end -= 1;
  }
  return `${str.slice(0, end)}…`;
}

export function renderShareCardToCanvas(canvas, model, { format = 'story' } = {}) {
  const { width, height } = CARD_SIZES[format] ?? CARD_SIZES.story;
  const isStory = format !== 'square';
  const en = model.language === 'en';
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const uiFont = '"Avenir Next", "Helvetica Neue", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  const handFont = '"Bradley Hand", "Segoe Print", "Gaegu", cursive';

  // Background
  ctx.fillStyle = '#06070a';
  ctx.fillRect(0, 0, width, height);

  // Ambient space glow behind the orbital atom
  const atomCx = width / 2;
  const atomCy = isStory ? 840 : 485;
  const glow = ctx.createRadialGradient(atomCx, atomCy, 24, atomCx, atomCy, isStory ? 440 : 310);
  glow.addColorStop(0, 'rgba(255, 250, 238, 0.14)');
  glow.addColorStop(0.45, 'rgba(244, 114, 114, 0.06)');
  glow.addColorStop(0.75, 'rgba(112, 180, 255, 0.04)');
  glow.addColorStop(1, 'rgba(6, 7, 10, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Outer card border
  const pad = 44;
  drawRoundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, 36);
  ctx.strokeStyle = 'rgba(255, 248, 233, 0.14)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header badge & date
  const contentX = 88;
  const contentW = width - contentX * 2;
  let cursorY = isStory ? 118 : 96;

  drawRoundedRect(ctx, contentX, cursorY, 272, 46, 23);
  ctx.fillStyle = 'rgba(255, 248, 233, 0.07)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 248, 233, 0.18)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 248, 233, 0.82)';
  ctx.font = `700 20px ${uiFont}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('ATOMFOLIO · ATOM CARD', contentX + 22, cursorY + 24);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(250, 240, 220, 0.48)';
  ctx.font = `600 22px ${uiFont}`;
  ctx.fillText(model.dateLabel, width - contentX, cursorY + 24);
  ctx.textAlign = 'left';

  // Title & Hero return
  cursorY += isStory ? 96 : 74;
  ctx.fillStyle = 'rgba(255, 250, 240, 0.96)';
  ctx.font = `700 ${isStory ? 54 : 44}px ${uiFont}`;
  ctx.fillText(truncateText(ctx, model.title, contentW), contentX, cursorY);

  cursorY += isStory ? 78 : 62;
  const returnText = formatSignedPct(model.returnRate);
  ctx.fillStyle = colorForReturn(model.returnRate);
  ctx.font = `700 ${isStory ? 76 : 58}px ${uiFont}`;
  ctx.fillText(returnText, contentX, cursorY);

  // Total value OR privacy badge
  cursorY += isStory ? 62 : 48;
  ctx.font = `600 ${isStory ? 26 : 22}px ${uiFont}`;
  if (model.totalValueText) {
    ctx.fillStyle = 'rgba(255, 248, 233, 0.78)';
    const meta = en
      ? `${model.totalValueText} · ${model.holdingsCount} holdings`
      : `${model.totalValueText} · ${model.holdingsCount}개 종목`;
    ctx.fillText(meta, contentX, cursorY);
  } else {
    ctx.fillStyle = 'rgba(250, 240, 220, 0.56)';
    const meta = en
      ? `${model.holdingsCount} holdings · Weights only (amounts hidden)`
      : `${model.holdingsCount}개 종목 · 금액 숨김 (비중만 공유)`;
    ctx.fillText(meta, contentX, cursorY);
  }

  // Orbital Atom Graphic
  const rx = isStory ? 310 : 210;
  const ry = isStory ? 118 : 80;
  const orbitAngles = [-30, 28, 86];

  for (const deg of orbitAngles) {
    ctx.save();
    ctx.translate(atomCx, atomCy);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 248, 233, 0.26)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();
  }

  // Nucleus
  const nucR = isStory ? 32 : 24;
  ctx.beginPath();
  ctx.arc(atomCx, atomCy, nucR + 12, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 248, 233, 0.25)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(atomCx, atomCy, nucR, 0, Math.PI * 2);
  ctx.fillStyle = '#f8f6f0';
  ctx.fill();

  // Electrons from actual top holdings
  const electronSlots = [
    { deg: -30, t: 2.35 },
    { deg: 28, t: 0.45 },
    { deg: 86, t: 5.05 },
    { deg: -30, t: 5.55 },
    { deg: 28, t: 3.45 },
    { deg: 86, t: 1.9 },
  ];
  const electrons = model.holdings.slice(0, 6);
  const maxWeight = Math.max(1, ...electrons.map((h) => h.weightPercent || 0));

  electrons.forEach((holding, index) => {
    const slot = electronSlots[index % electronSlots.length];
    const rad = (slot.deg * Math.PI) / 180;
    const x0 = rx * Math.cos(slot.t);
    const y0 = ry * Math.sin(slot.t);
    const ex = x0 * Math.cos(rad) - y0 * Math.sin(rad) + atomCx;
    const ey = x0 * Math.sin(rad) + y0 * Math.cos(rad) + atomCy;
    const scale = 0.55 + 0.45 * ((holding.weightPercent || 0) / maxWeight);
    const radius = (isStory ? 24 : 18) * scale;
    const color =
      holding.returnRate == null
        ? index === 2
          ? GOLD_COLOR
          : NEUTRAL_COLOR
        : colorForReturn(holding.returnRate);

    // Electron halo
    ctx.beginPath();
    ctx.arc(ex, ey, radius + 7, 0, Math.PI * 2);
    ctx.strokeStyle = `${color}55`;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Electron dot
    ctx.beginPath();
    ctx.arc(ex, ey, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    // Label
    const shortName = holding.code || holding.label.slice(0, 10);
    ctx.font = `700 ${isStory ? 26 : 20}px ${handFont}`;
    ctx.fillStyle = 'rgba(255, 250, 242, 0.9)';
    const onLeft = ex < atomCx;
    ctx.textAlign = onLeft ? 'right' : 'left';
    ctx.fillText(shortName, onLeft ? ex - radius - 14 : ex + radius + 14, ey + 2);
    ctx.textAlign = 'left';
  });

  // Top Holdings Breakdown Card
  const cardTop = isStory ? 1230 : 715;
  const visibleRows = model.holdings.slice(0, isStory ? 5 : 4);
  const rowH = isStory ? 84 : 56;
  const cardH = (isStory ? 96 : 68) + visibleRows.length * rowH;

  drawRoundedRect(ctx, contentX, cardTop, contentW, cardH, 26);
  ctx.fillStyle = 'rgba(255, 248, 233, 0.045)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 248, 233, 0.12)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = 'rgba(250, 240, 220, 0.62)';
  ctx.font = `700 ${isStory ? 22 : 18}px ${uiFont}`;
  ctx.fillText(
    en ? 'TOP HOLDINGS' : '상위 보유 비중',
    contentX + 34,
    cardTop + (isStory ? 44 : 32),
  );

  if (model.top3Share > 0) {
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(250, 240, 220, 0.48)';
    ctx.font = `600 ${isStory ? 20 : 17}px ${uiFont}`;
    ctx.fillText(
      en
        ? `Top 3 · ${Math.round(model.top3Share)}%`
        : `상위 3종목 · ${Math.round(model.top3Share)}%`,
      contentX + contentW - 34,
      cardTop + (isStory ? 44 : 32),
    );
    ctx.textAlign = 'left';
  }

  visibleRows.forEach((holding, idx) => {
    const ryPos = cardTop + (isStory ? 96 : 68) + idx * rowH;
    const barX = contentX + 34;
    const barW = contentW - 68;
    const weightRatio = Math.max(0.03, Math.min(1, (holding.weightPercent || 0) / 100));

    // Name & weight
    ctx.fillStyle = 'rgba(255, 250, 240, 0.94)';
    ctx.font = `700 ${isStory ? 26 : 21}px ${uiFont}`;
    ctx.fillText(truncateText(ctx, holding.label, barW - 220), barX, ryPos);

    ctx.textAlign = 'right';
    const pctStr = `${holding.weightPercent.toFixed(1)}%`;
    const retStr = holding.returnRate != null ? `  ${formatSignedPct(holding.returnRate)}` : '';
    ctx.fillStyle = 'rgba(255, 248, 233, 0.9)';
    ctx.font = `700 ${isStory ? 24 : 20}px ${uiFont}`;
    const retW = retStr ? ctx.measureText(retStr).width : 0;
    ctx.fillText(pctStr, barX + barW - retW, ryPos);
    if (retStr) {
      ctx.fillStyle = colorForReturn(holding.returnRate);
      ctx.fillText(retStr, barX + barW, ryPos);
    }
    ctx.textAlign = 'left';

    // Progress bar
    const trackY = ryPos + (isStory ? 26 : 18);
    drawRoundedRect(ctx, barX, trackY, barW, isStory ? 10 : 7, 5);
    ctx.fillStyle = 'rgba(255, 248, 233, 0.1)';
    ctx.fill();

    drawRoundedRect(ctx, barX, trackY, Math.max(12, barW * weightRatio), isStory ? 10 : 7, 5);
    ctx.fillStyle =
      holding.returnRate == null ? 'rgba(255, 248, 233, 0.72)' : colorForReturn(holding.returnRate);
    ctx.fill();
  });

  // Footer
  const footerY = height - (isStory ? 102 : 76);
  ctx.fillStyle = 'rgba(255, 248, 233, 0.76)';
  ctx.font = `700 ${isStory ? 24 : 20}px ${uiFont}`;
  ctx.fillText('atomfolio.vercel.app', contentX, footerY);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(250, 240, 220, 0.42)';
  ctx.font = `500 ${isStory ? 20 : 17}px ${uiFont}`;
  ctx.fillText(
    en ? 'For visualization only · Not investment advice' : '시각화 참고용 · 투자 권유 아님',
    width - contentX,
    footerY,
  );
  ctx.textAlign = 'left';

  return canvas;
}
