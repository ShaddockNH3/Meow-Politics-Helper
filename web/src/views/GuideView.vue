<script setup>
import {
  NCard,
  NFlex,
  NLi,
  NPageHeader,
  NText,
  NUl,
} from 'naive-ui'
import { IS_STATIC_MODE } from '../api'
import { goBack } from '../stores/app'
</script>

<template>
  <n-flex vertical :size="14" style="min-width: 0">
    <n-page-header title="使用指南" @back="goBack" />

    <n-card title="快速开始" size="medium">
      <n-ul>
        <n-li v-if="IS_STATIC_MODE">
          打开网页即可直接开始刷题，内置题库自动按需加载，无需安装任何程序。
        </n-li>
        <n-li v-else>
          启动程序后会自动打开浏览器，内置题库已打包在单文件中，无需配置任何外部环境。
        </n-li>
        <n-li v-if="IS_STATIC_MODE">
          所有刷题记录、错题与自定义题库仅保存在当前浏览器中；顶栏右上角可一键切换浅色与深色模式。
        </n-li>
        <n-li v-else>
          首次输入用户 ID 即可建立本地记录；顶栏右上角可一键切换浅色与深色模式。
        </n-li>
        <n-li>选课程 → 选模式 → 选章节 → 开始。</n-li>
      </n-ul>
    </n-card>

    <n-card title="三种模式" size="medium">
      <n-ul>
        <n-li><strong>速刷模式</strong>：直接看题与答案，适合考前快速过一遍。</n-li>
        <n-li><strong>答题模式</strong>：逐题作答判分，自动记录统计与错题，未做完的进度自动保留。</n-li>
        <n-li><strong>错题回顾</strong>：只刷错题，支持开启「答对后自动移出错题本」。</n-li>
      </n-ul>
    </n-card>

    <n-card title="键盘操作" size="medium">
      <n-ul>
        <n-li>
          <n-text code>A</n-text> / <n-text code>B</n-text> / <n-text code>C</n-text> /
          <n-text code>D</n-text> / <n-text code>E</n-text> 选择或取消选项。
        </n-li>
        <n-li><n-text code>Enter</n-text> 提交当前题；答案揭晓后再按一次进入下一题。</n-li>
        <n-li>
          <n-text code>←</n-text> 上一题，<n-text code>→</n-text> 下一题，
          <n-text code>Esc</n-text> 结束本轮；可在「快捷键」页改键。
        </n-li>
      </n-ul>
    </n-card>

    <n-card title="题库与数据" size="medium">
      <n-ul>
        <n-li>在「导入题库」页复制提示词发给任意 AI，把返回的 JSON 粘贴回来即可创建自定义题库。</n-li>
        <n-li v-if="IS_STATIC_MODE">
          数据仅保存在当前浏览器 <n-text code>localStorage</n-text> 中，清除浏览器缓存或更换设备不会自动同步。
        </n-li>
        <n-li v-else>
          数据按账号独立保存在 <n-text code>user_data/</n-text> 目录，换电脑时整体复制该目录即可迁移。
        </n-li>
      </n-ul>
    </n-card>
  </n-flex>
</template>
