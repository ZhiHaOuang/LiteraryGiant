import { requestValue } from '../../shared/client-api.js'
export const request = (input, signal) => requestValue('books', input, signal, 'Request failed')

export async function reviewAcceptance(input) {
  const review = await request({...input, action:'acceptance-review'})
  if (!review || typeof review.reviewToken !== 'string' || !Object.hasOwn(review,'supervision'))
    throw new Error('未收到采用预览，请刷新后重试。')
  return review
}
