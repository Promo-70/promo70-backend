import { expectValidationError } from '../common/testing/expect-validation-error.js';
import {
  BcvFormatError,
  parseBcvUsdRate,
  rateValue,
  venezuelanNumber,
} from './rate.rules.js';

/** The rate block of the BCV home page, as it is published (trimmed to the parts that matter). */
const BCV_PAGE = `
<div id="euro" class="col-sm-12 col-xs-12 "><div class="field-content"><div class="row recuadrotsmc">
  <div class="col-sm-6 col-xs-6"><span> EUR </span></div>
  <div class="col-sm-6 col-xs-6 centrado textp"><strong class="strong-tb"> 1.011,44722928</strong> </div>
</div></div></div>
<div id="dolar" class="col-sm-12 col-xs-12 ">
  <div class="field-content" >
    <div class="row recuadrotsmc">
      <div class="col-sm-6 col-xs-6">
        <img src="/sites/default/files/dollar-04_2.png" class="icono_bss_blanco1" style="margin-left: 10px;">
        <span style="display: inline; margin-left: 15px;"> USD</span> </div>
      <div class="col-sm-6 col-xs-6 centrado textp" style="padding-top:2px; font-weight: bold;" > <strong class="strong-tb">947,40280000</strong>  </div>
    </div>
  </div>
</div>
<div class="pull-right dinpro center">
Fecha Valor: <span  property="dc:date" datatype="xsd:dateTime" content="2026-12-21T00:00:00-04:00" class="date-display-single">Lunes, 21 Diciembre  2026</span>
</div>`;

describe('parseBcvUsdRate', () => {
  it('reads the USD value from #dolar (not the EUR above it) and the "Fecha Valor"', () => {
    expect(parseBcvUsdRate(BCV_PAGE)).toEqual({
      value: '947.402800',
      effectiveDate: new Date('2026-12-21T04:00:00.000Z'),
    });
  });

  it('fails without touching anything when the page changed', () => {
    expect(() =>
      parseBcvUsdRate(BCV_PAGE.replace('id="dolar"', 'id="usd"')),
    ).toThrow(BcvFormatError);
    expect(() =>
      parseBcvUsdRate(BCV_PAGE.replace('947,40280000', 'N/D')),
    ).toThrow(BcvFormatError);
    expect(() =>
      parseBcvUsdRate(
        BCV_PAGE.replace('property="dc:date"', 'property="other"'),
      ),
    ).toThrow(BcvFormatError);
    expect(() =>
      parseBcvUsdRate(BCV_PAGE.replace('2026-12-21T00:00:00-04:00', 'mañana')),
    ).toThrow(BcvFormatError);
  });
});

describe('venezuelanNumber', () => {
  it.each([
    ['947,40280000', '947.402800'],
    ['1.011,44722928', '1011.447229'],
    ['36,5', '36.500000'],
    ['1.234.567,0000005', '1234567.000001'],
    ['40', '40.000000'],
  ])('%s -> %s', (text, value) => {
    expect(venezuelanNumber(text)).toBe(value);
  });

  it.each(['0,00', '9.47,40', '947.4028', '', '-1,00'])(
    'rejects %j',
    (text) => {
      expect(() => venezuelanNumber(text)).toThrow(BcvFormatError);
    },
  );
});

describe('rateValue', () => {
  it('accepts up to 6 decimals above zero', () => {
    expect(rateValue('947.402800')).toBe('947.402800');
  });

  it.each([
    [undefined, 'REQUIRED'],
    ['  ', 'REQUIRED'],
    ['0', 'INVALID'],
    ['-5', 'INVALID'],
    ['1.1234567', 'INVALID'],
    ['1234567890123.5', 'INVALID'],
    ['abc', 'INVALID'],
  ])('%j is %s', async (raw, reason) => {
    await expectValidationError(
      Promise.resolve().then(() => rateValue(raw)),
      'rateValue',
      reason,
    );
  });
});
