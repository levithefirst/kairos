import DefaultTheme from 'vitepress/theme-without-fonts'
import './custom.css'
import LoopDiagram from './components/LoopDiagram.vue'
import Stat from './components/Stat.vue'
export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('LoopDiagram', LoopDiagram)
    app.component('Stat', Stat)
  },
}
