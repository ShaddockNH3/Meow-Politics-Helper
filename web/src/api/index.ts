import { httpApi } from './client'
import { LOCAL_USER_ID, localApi } from './local'

export const IS_STATIC_MODE = import.meta.env.VITE_STATIC_MODE === 'true'
export { LOCAL_USER_ID }
export const api = IS_STATIC_MODE ? localApi : httpApi
