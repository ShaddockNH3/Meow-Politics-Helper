<script setup>
import {
  NCard,
  NFlex,
  NLi,
  NPageHeader,
  NTag,
  NText,
  NUl,
} from 'naive-ui'
import { goBack } from '../stores/app'
</script>

<template>
  <n-flex vertical :size="16">
    <n-page-header
      title="使用指南"
      subtitle="三分钟上手喵喵学习小助手 v4.3"
      @back="goBack"
    />

    <n-card title="🐾 快速开始" size="medium">
      <n-ul>
        <n-li>
          启动单文件程序后会自动打开默认浏览器，内置毛概与多套习概完整章节题库，无需配置任何外部环境。
        </n-li>
        <n-li>
          首次使用输入专属学习代号（User ID）即自动建档；右上角太阳/月亮按钮支持一键切换<strong>暖阳浅色</strong>与<strong>夜猫护眼深色模式</strong>。
        </n-li>
        <n-li>
          标准动线：<strong>选课程题库 → 选学习模式 → 勾选导论/章节 → 开始刷题</strong>。
        </n-li>
      </n-ul>
    </n-card>

    <n-card title="📚 三种学习模式" size="medium">
      <n-ul>
        <n-li>
          <n-tag size="small" round :bordered="false" type="warning">速刷模式</n-tag>
          题干与标准答案同屏展示，适合首轮浏览与考前一小时极速过题。
        </n-li>
        <n-li style="margin-top: 8px">
          <n-tag size="small" round :bordered="false" type="primary">答题模式</n-tag>
          闭卷自测，服务端判分并实时沉淀错题本；中途离开自动保存书签进度，切回上一题保留作答快照。
        </n-li>
        <n-li style="margin-top: 8px">
          <n-tag size="small" round :bordered="false" type="error">错题回顾</n-tag>
          按课程独立整理错题，支持开启「答对后自动移出错题本」，逐个击破薄弱考点。
        </n-li>
      </n-ul>
    </n-card>

    <n-card title="⌨️ 全键盘刷题流" size="medium">
      <n-ul>
        <n-li>
          按 <n-text code>A</n-text> / <n-text code>B</n-text> / <n-text code>C</n-text> /
          <n-text code>D</n-text> / <n-text code>E</n-text> 直接选中或取消对应选项。
        </n-li>
        <n-li>
          按 <n-text code>Enter</n-text> 提交当前答案；判分揭晓后再按一次直接进入下一题。
        </n-li>
        <n-li>
          按 <n-text code>←</n-text> / <n-text code>→</n-text> 前后翻题，按
          <n-text code>Esc</n-text> 安全结束练习；所有键位均可在「快捷键」页自定义。
        </n-li>
      </n-ul>
    </n-card>

    <n-card title="💾 题库定制与本地数据" size="medium">
      <n-ul>
        <n-li>
          在「导入题库」页一键复制标准提示词，配合学习资料发给任意 AI 网页端，将生成的 JSON 粘贴即可导入。
        </n-li>
        <n-li>
          多账号在局域网共用同一台电脑服务时，各自的自定义题库、错题本与统计数据均严格按账号隔离在
          <n-text code>user_data/&lt;用户ID&gt;/</n-text> 下。
        </n-li>
        <n-li>
          换电脑时只需将同目录的 <n-text code>user_data/</n-text> 文件夹整体复制过去即可完整迁移；分享程序给同学时请勿打包自己的 <n-text code>user_data/</n-text>。
        </n-li>
      </n-ul>
    </n-card>
  </n-flex>
</template>
