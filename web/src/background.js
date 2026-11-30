// 生成柔和克制的猫爪与星点平铺 SVG 背景纹理（内联 Data URI，无需外部静态 CSS 文件，自适应浅色与深色模式）
function buildCatPatternURI(strokeColor, fillOpacity) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="140" viewBox="0 0 140 140">
    <g fill="${strokeColor}" fill-opacity="${fillOpacity}">
      <!-- 左上小猫爪 -->
      <g transform="translate(26 28) rotate(-18)">
        <ellipse cx="10" cy="13" rx="5.2" ry="4.2"/>
        <circle cx="3.5" cy="6.5" r="2.1"/>
        <circle cx="8" cy="4.2" r="2.2"/>
        <circle cx="13" cy="4.5" r="2.2"/>
        <circle cx="17" cy="7.2" r="2.1"/>
      </g>
      <!-- 右下小猫头剪影 -->
      <g transform="translate(92 88) rotate(14)">
        <path d="M4 7 L6.5 1.5 L10 5.2 Q12 4.6 14 5.2 L17.5 1.5 L20 7 A8.5 7.5 0 1 1 4 7 Z"/>
      </g>
      <!-- 点缀柔和小圆点 -->
      <circle cx="106" cy="32" r="1.8"/>
      <circle cx="38" cy="108" r="1.6"/>
    </g>
  </svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

const LIGHT_PATTERN = buildCatPatternURI('#C97A42', '0.065')
const DARK_PATTERN = buildCatPatternURI('#F09252', '0.045')

export function layoutBackgroundStyle(isDark) {
  if (isDark) {
    return {
      minHeight: '100vh',
      width: '100%',
      overflowX: 'clip',
      backgroundColor: '#171412',
      backgroundImage: `radial-gradient(circle at 15% 0%, rgba(240, 146, 82, 0.08), transparent 45%), radial-gradient(circle at 85% 10%, rgba(212, 148, 42, 0.05), transparent 40%), ${DARK_PATTERN}`,
      backgroundRepeat: 'no-repeat, no-repeat, repeat',
    }
  }
  return {
    minHeight: '100vh',
    width: '100%',
    overflowX: 'clip',
    backgroundColor: '#FAF6F1',
    backgroundImage: `radial-gradient(circle at 12% 0%, rgba(230, 138, 76, 0.11), transparent 45%), radial-gradient(circle at 88% 8%, rgba(212, 148, 42, 0.08), transparent 40%), ${LIGHT_PATTERN}`,
    backgroundRepeat: 'no-repeat, no-repeat, repeat',
  }
}
