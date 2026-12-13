import {
  buildGithubPortfolioBundle,
  buildInterviewSummaryMarkdown,
  buildStandalonePortfolioHtml,
  type PortfolioInput,
} from '@/core/portfolioBuilder'
import { exportPortfolioBundle, exportTextFile } from '@/lib/tauriBridge'

/** 提出物を書き出す。書き出しボタンと再試行のどちらから呼んでも、対象が 0 件なら何も作らない */
export async function exportPortfolio(format: number, input: PortfolioInput) {
  if (!input.artifacts.length) throw new Error('出力する作品を 1 件以上選んでください')
  if (format === 1) return exportPortfolioBundle(buildGithubPortfolioBundle(input))
  if (format === 0) return exportTextFile('index.html', buildStandalonePortfolioHtml(input))
  return exportTextFile('STAR.md', buildInterviewSummaryMarkdown(input))
}
