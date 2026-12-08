import fs from 'node:fs'

const source = fs.readFileSync('G:/JD_Agent/dev/mock-zhipin.html', 'utf8')
const html = source
  .replace(/<script>window\.__JD_EXT_BASE__ = '\/'<\/script>/, '')
  .replace(/<script src="\/src\/platform\.js"><\/script>/, '')
  .replace(/<script src="\/src\/content\.js"><\/script>/, '')
  .replace('本地模拟页', '扩展测试页')

fs.writeFileSync('G:/JD_Agent/dev/mock-zhipin-ext.html', html, 'utf8')
console.log(html.includes('src/content.js') ? 'still has script' : 'ok, no page scripts')