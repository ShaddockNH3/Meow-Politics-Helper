const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Segoe UI", "Microsoft YaHei", sans-serif'

// 暖阳橘猫（浅色主题）：燕麦奶白底 + 琥珀焦糖橘主色 + 浓缩可可深棕文字
export const lightThemeOverrides = {
  common: {
    primaryColor: '#D97736',
    primaryColorHover: '#E68A4C',
    primaryColorPressed: '#BA5F24',
    primaryColorSuppl: '#D97736',
    infoColor: '#5B7FA6',
    infoColorHover: '#6F92B8',
    infoColorPressed: '#496A8E',
    successColor: '#3D8B62',
    successColorHover: '#4FA075',
    successColorPressed: '#2E724E',
    warningColor: '#D4942A',
    warningColorHover: '#E0A542',
    warningColorPressed: '#B57B1C',
    errorColor: '#C94A38',
    errorColorHover: '#D85E4D',
    errorColorPressed: '#A93828',
    textColorBase: '#2C221E',
    textColor1: '#2C221E',
    textColor2: '#5C4E46',
    textColor3: '#8E7F76',
    borderColor: '#EAE0D5',
    dividerColor: '#EFE6DC',
    cardColor: '#FFFFFF',
    modalColor: '#FFFDF9',
    popoverColor: '#FFFDF9',
    bodyColor: '#FAF6F1',
    tableHeaderColor: '#F5EFE7',
    actionColor: '#F6F0E8',
    hoverColor: 'rgba(217, 119, 54, 0.08)',
    borderRadius: '12px',
    borderRadiusSmall: '8px',
    fontSize: '14px',
    fontFamily: FONT_STACK,
  },
  Layout: {
    color: '#FAF6F1',
    headerColor: 'rgba(255, 253, 249, 0.92)',
    headerBorderColor: '#ECE2D7',
  },
  Card: {
    color: '#FFFFFF',
    colorEmbedded: '#F6F0E8',
    borderColor: '#EAE0D5',
    borderRadius: '12px',
    paddingMedium: '18px 20px',
    paddingSmall: '14px 16px',
  },
  Button: {
    borderRadiusMedium: '10px',
    borderRadiusLarge: '12px',
    borderRadiusSmall: '8px',
    fontWeightStrong: '600',
  },
  Tag: {
    borderRadius: '6px',
  },
  Alert: {
    borderRadius: '10px',
    colorInfo: '#F7F1E9',
    borderInfo: '1px solid #E8DDD0',
    iconColorInfo: '#C97A42',
    colorWarning: '#FDF5EB',
    borderWarning: '1px solid #F0D9BE',
    colorSuccess: '#EFF8F3',
    borderSuccess: '1px solid #CBE6D6',
    colorError: '#FDF2F0',
    borderError: '1px solid #F2CFC9',
  },
  Progress: {
    fillColor: '#D97736',
    railColor: '#EDE4DA',
  },
}

// 夜猫自习室（深色主题）：深烘咖啡炭底 + 柔和蜜桃琥珀主色 + 羊皮暖白文字
export const darkThemeOverrides = {
  common: {
    primaryColor: '#F09252',
    primaryColorHover: '#F5A670',
    primaryColorPressed: '#D97A3B',
    primaryColorSuppl: '#F09252',
    infoColor: '#7AA2CC',
    infoColorHover: '#8FB3D9',
    infoColorPressed: '#638BB5',
    successColor: '#5BB381',
    successColorHover: '#71C294',
    successColorPressed: '#48996B',
    warningColor: '#E6AD4C',
    warningColorHover: '#EEBC68',
    warningColorPressed: '#CA9336',
    errorColor: '#E06C5A',
    errorColorHover: '#E88272',
    errorColorPressed: '#C55544',
    textColorBase: '#F3ECE6',
    textColor1: '#F3ECE6',
    textColor2: '#C4B7AD',
    textColor3: '#8D8077',
    borderColor: '#352E2A',
    dividerColor: '#2E2824',
    cardColor: '#221E1B',
    modalColor: '#292420',
    popoverColor: '#292420',
    bodyColor: '#171412',
    tableHeaderColor: '#1E1A18',
    actionColor: '#2A2420',
    hoverColor: 'rgba(240, 146, 82, 0.12)',
    borderRadius: '12px',
    borderRadiusSmall: '8px',
    fontSize: '14px',
    fontFamily: FONT_STACK,
  },
  Layout: {
    color: '#171412',
    headerColor: 'rgba(28, 24, 22, 0.92)',
    headerBorderColor: '#2F2925',
  },
  Card: {
    color: '#221E1B',
    colorEmbedded: '#1C1816',
    borderColor: '#352E2A',
    borderRadius: '12px',
    paddingMedium: '18px 20px',
    paddingSmall: '14px 16px',
  },
  Button: {
    borderRadiusMedium: '10px',
    borderRadiusLarge: '12px',
    borderRadiusSmall: '8px',
    fontWeightStrong: '600',
  },
  Tag: {
    borderRadius: '6px',
  },
  Alert: {
    borderRadius: '10px',
    colorInfo: '#26201C',
    borderInfo: '1px solid #3B322C',
    iconColorInfo: '#F09252',
    colorWarning: '#2B221A',
    borderWarning: '1px solid #4A3828',
    colorSuccess: '#1B2A22',
    borderSuccess: '1px solid #2D4A3A',
    colorError: '#2E1E1C',
    borderError: '1px solid #52322D',
  },
  Progress: {
    fillColor: '#F09252',
    railColor: '#312B27',
  },
}

// 课程选中卡片的 Naive UI Card 局部主题覆盖
export function courseCardOverrides(isDark, active) {
  if (!active) return undefined
  return isDark
    ? {
        borderColor: '#F09252',
        color: '#2C231D',
      }
    : {
        borderColor: '#D97736',
        color: '#FFF9F3',
      }
}

// 答题选项卡片的 Naive UI Card 局部主题覆盖（default / selected / correct / wrong）
export function optionCardOverrides(isDark, status) {
  if (status === 'correct') {
    return isDark
      ? { borderColor: '#5BB381', color: '#1B2A22' }
      : { borderColor: '#3D8B62', color: '#EFF8F3' }
  }
  if (status === 'wrong') {
    return isDark
      ? { borderColor: '#E06C5A', color: '#2E1E1C' }
      : { borderColor: '#C94A38', color: '#FDF2F0' }
  }
  if (status === 'selected') {
    return isDark
      ? { borderColor: '#F09252', color: '#2D231C' }
      : { borderColor: '#D97736', color: '#FFF8F1' }
  }
  return undefined
}
