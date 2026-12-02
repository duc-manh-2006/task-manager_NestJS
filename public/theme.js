// Áp dụng trước khi tải CSS để tránh chớp nền sáng khi đã chọn chế độ tối.
try {
  document.documentElement.dataset.theme = localStorage.getItem('theme') === 'dark' ? 'dark' : 'light';
} catch {
  document.documentElement.dataset.theme = 'light';
}
