// 从仓库根目录 clean_outputs/ 导出静态题库 JSON 到 web/public/banks/，供 GitHub Pages 纯前端模式按需加载。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const webDir = path.resolve(__dirname, '..')
const repoDir = path.resolve(webDir, '..')
const sourceDir = path.join(repoDir, 'clean_outputs')
const usePublic = process.argv.includes('--public')
const outDir = path.join(webDir, usePublic ? 'public' : 'dist', 'banks')
const outLabel = usePublic ? 'web/public/banks/' : 'web/dist/banks/'

const BANK_KEY_PATTERN = /^[a-z0-9_-]+$/

function resolveCategory(meta) {
  const explicit = String(meta.category || '').trim()
  if (explicit) return explicit
  const name = String(meta.name || '')
  const key = String(meta.key || '')
  if (name.includes('毛概') || key.startsWith('maogai')) return '毛概'
  if (name.includes('习概') || key.startsWith('xigai')) return '习概'
  return '内置'
}

function detectMaxChapter(dirPath) {
  for (let i = 0; ; i++) {
    if (!fs.existsSync(path.join(dirPath, `${i}.json`))) {
      return i - 1
    }
  }
}

function chapterNamesList(chapterNamesMap, maxChapter) {
  if (!chapterNamesMap || Object.keys(chapterNamesMap).length === 0) return undefined
  const names = new Array(maxChapter + 1).fill('')
  for (let i = 0; i <= maxChapter; i++) {
    const raw = String(chapterNamesMap[String(i)] || '').trim()
    if (raw) names[i] = raw
  }
  return names
}

function loadBuiltinDir(dirPath) {
  const metaPath = path.join(dirPath, 'meta.json')
  if (!fs.existsSync(metaPath)) {
    throw new Error('缺少 meta.json')
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
  const key = String(meta.key || '').trim()
  const name = String(meta.name || '').trim()
  if (!BANK_KEY_PATTERN.test(key)) {
    throw new Error(`meta.json 的 key "${key}" 不合法`)
  }
  if (!name) {
    throw new Error('meta.json 缺少 name')
  }

  let maxChapter
  if (meta.max_chapter !== undefined && meta.max_chapter !== null) {
    maxChapter = Number(meta.max_chapter)
    if (!Number.isInteger(maxChapter) || maxChapter < 0) {
      throw new Error('max_chapter 不能为负数或非整数')
    }
  } else {
    maxChapter = detectMaxChapter(dirPath)
    if (maxChapter < 0) {
      throw new Error('目录中没有找到任何章节文件（0.json、1.json…）')
    }
  }

  const chapters = {}
  let questionCount = 0
  for (let i = 0; i <= maxChapter; i++) {
    const chKey = String(i)
    const chPath = path.join(dirPath, `${chKey}.json`)
    let list = []
    if (fs.existsSync(chPath)) {
      const parsed = JSON.parse(fs.readFileSync(chPath, 'utf8'))
      if (Array.isArray(parsed)) list = parsed
    } else {
      console.warn(`[export-banks] 题库 ${key} 缺少章节 ${chKey}.json，初始化为空章节`)
    }
    chapters[chKey] = list
    questionCount += list.length
  }

  const chapterNamesMap =
    meta.chapter_names && typeof meta.chapter_names === 'object' ? meta.chapter_names : {}

  return {
    summary: {
      key,
      name,
      category: resolveCategory({ ...meta, key, name }),
      max_chapter: maxChapter,
      chapter_names: chapterNamesList(chapterNamesMap, maxChapter),
      custom: false,
      question_count: questionCount,
      incorrect_count: 0,
    },
    payload: {
      key,
      name,
      category: resolveCategory({ ...meta, key, name }),
      max_chapter: maxChapter,
      chapter_names: chapterNamesMap,
      chapters,
    },
  }
}

function main() {
  if (!fs.existsSync(sourceDir)) {
    throw new Error(`找不到源题库目录: ${sourceDir}`)
  }

  fs.rmSync(outDir, { recursive: true, force: true })
  fs.mkdirSync(outDir, { recursive: true })

  const entries = fs.readdirSync(sourceDir, { withFileTypes: true })
  const banks = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const dirPath = path.join(sourceDir, entry.name)
    try {
      const bank = loadBuiltinDir(dirPath)
      banks.push(bank)
    } catch (err) {
      console.warn(`[export-banks] 跳过目录 ${entry.name}: ${err.message}`)
    }
  }

  // 与后端保持一致：毛概排在最前，其余按名称稳定排序
  banks.sort((a, b) => {
    const aMao = a.summary.key === 'maogai'
    const bMao = b.summary.key === 'maogai'
    if (aMao !== bMao) return aMao ? -1 : 1
    return a.summary.name.localeCompare(b.summary.name, 'zh-CN')
  })

  for (const bank of banks) {
    fs.writeFileSync(
      path.join(outDir, `${bank.summary.key}.json`),
      JSON.stringify(bank.payload),
      'utf8',
    )
  }

  const index = banks.map((b) => b.summary)
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index, null, 2), 'utf8')

  const totalQuestions = index.reduce((sum, item) => sum + item.question_count, 0)
  console.log(
    `[export-banks] 已导出 ${index.length} 套内置题库（共 ${totalQuestions} 题）-> ${outLabel}`,
  )
}

main()
