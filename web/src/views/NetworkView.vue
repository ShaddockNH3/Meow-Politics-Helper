<script setup>
import { onMounted, ref } from 'vue'
import {
  NAlert,
  NButton,
  NCard,
  NFlex,
  NIcon,
  NList,
  NListItem,
  NPageHeader,
  NSpace,
  NSpin,
  NTag,
  NText,
  NThing,
  useMessage,
} from 'naive-ui'
import { Copy, RefreshCw, Smartphone } from 'lucide-vue-next'
import { IS_STATIC_MODE } from '../api'
import { goBack, loadNetworkInfo, state } from '../stores/app'

const message = useMessage()
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    await loadNetworkInfo()
  } catch (err) {
    message.error(err.message)
  } finally {
    loading.value = false
  }
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    message.success('访问地址已复制')
  } catch {
    message.warning('复制受限，请长按或手动选中地址')
  }
}

onMounted(load)
</script>

<template>
  <n-flex vertical :size="16">
    <n-page-header
      :title="IS_STATIC_MODE ? '分享网页链接' : '手机局域网访问'"
      :subtitle="
        IS_STATIC_MODE
          ? '手机或任意设备打开下方链接即可直接刷题，进度各自保存在本地浏览器中'
          : '手机与电脑连接同一 Wi-Fi 或个人热点，即可直接在手机浏览器刷题'
      "
      @back="goBack"
    >
      <template v-if="!IS_STATIC_MODE" #extra>
        <n-button size="small" secondary :loading="loading" @click="load">
          <template #icon>
            <n-icon :size="14"><RefreshCw :stroke-width="2" /></n-icon>
          </template>
          重新检测网卡
        </n-button>
      </template>
    </n-page-header>

    <n-card v-if="state.networkInfo" size="medium">
      <n-flex vertical :size="14">
        <n-list hoverable>
          <n-list-item>
            <n-thing
              :title="
                IS_STATIC_MODE
                  ? '当前网页地址（手机与电脑均可直接访问）'
                  : '本机回环地址（仅当前电脑可用）'
              "
            >
              <template #description>
                <n-text code>{{ state.networkInfo.local_url }}</n-text>
              </template>
            </n-thing>
            <template #suffix>
              <n-button
                size="small"
                secondary
                :type="IS_STATIC_MODE ? 'primary' : 'default'"
                @click="copy(state.networkInfo.local_url)"
              >
                <template #icon>
                  <n-icon :size="14"><Copy :stroke-width="2" /></n-icon>
                </template>
                复制
              </n-button>
            </template>
          </n-list-item>

          <n-list-item
            v-for="(item, index) in state.networkInfo.lan_urls"
            :key="item.url"
          >
            <n-thing>
              <template #header>
                <n-space align="center" :size="8">
                  <n-icon :size="15" :color="state.darkMode ? '#F09252' : '#D97736'">
                    <Smartphone :stroke-width="2" />
                  </n-icon>
                  <n-text strong>局域网地址 {{ index + 1 }}</n-text>
                  <n-tag size="tiny" round :bordered="false" type="info">{{ item.name }}</n-tag>
                </n-space>
              </template>
              <template #description>
                <n-text code>{{ item.url }}</n-text>
              </template>
            </n-thing>
            <template #suffix>
              <n-button size="small" secondary type="primary" @click="copy(item.url)">
                <template #icon>
                  <n-icon :size="14"><Copy :stroke-width="2" /></n-icon>
                </template>
                复制
              </n-button>
            </template>
          </n-list-item>
        </n-list>

        <n-alert
          v-if="!IS_STATIC_MODE && !state.networkInfo.lan_urls?.length"
          type="warning"
          :bordered="false"
        >
          暂时没有检测到活跃的局域网 IPv4 地址，请确认电脑已接入 Wi-Fi、有线局域网或手机热点。
        </n-alert>

        <n-alert type="info" :bordered="false">
          {{ state.networkInfo.hint }}
        </n-alert>
      </n-flex>
    </n-card>

    <n-card v-else size="medium">
      <n-flex align="center" justify="center" :size="10" style="padding: 24px 0">
        <n-spin size="small" />
        <n-text depth="3">正在检测可用局域网地址…</n-text>
      </n-flex>
    </n-card>
  </n-flex>
</template>
