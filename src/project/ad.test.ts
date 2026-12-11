// @vitest-environment jsdom
import { adParameters } from './ad';
import { tagAdParameters } from '../vast/write';
import { snapshotFixture } from '../vast/fixtures';

test('a tag overrides the ad', () => {
  const ad = { variables: { price: '¥980', shop: 'A' }, answers: 'https://a.example/{choice}' };
  const tag = { id: 't', name: 'T', snapshot: snapshotFixture(), extraImpressions: [], variables: { price: '¥1,080' } };
  expect(tagAdParameters(tag, ad)).toMatchObject({ vars: { price: '¥1,080', shop: 'A' }, answers: ad.answers });
  expect(adParameters({})).toEqual({});
  expect(adParameters({ qr: 'https://ad.example/' })).toEqual({ qr: 'https://ad.example/' });
  expect(adParameters({ click: 'https://ad.example/' })).toEqual({ click: 'https://ad.example/' });
});
