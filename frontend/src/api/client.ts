import axios from 'axios'

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 300000,
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('shot_review_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('shot_review_token')
      if (window.location.pathname !== '/login') {
        window.location.assign('/login')
      }
    }
    const message = err.response?.data?.message || err.message || '请求失败'
    return Promise.reject(new Error(message))
  },
)
