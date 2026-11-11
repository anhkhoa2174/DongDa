import { readFile } from 'fs/promises';
import { join } from 'path';
import { strFromU8, unzipSync } from 'fflate';
import * as XLSX from 'xlsx';
import { XlsxWuFormExporterService } from './xlsx-wu-form-exporter.service';

const dto = {
  branchId: '00000000-0000-0000-0000-000000000001', mtcn: '2751454064',
  bankAccountId: '00000000-0000-0000-0000-000000000010',
  customerName: 'ALEX ROBERTS', customerPhone: '0783269349', sendingCountry: 'AUSTRALIA', senderState: 'California',
  receiverDateOfBirth: '1983-06-21', currentAddress: '97DUONG 66 P THAO DIEN Q2',
  identityDocumentType: 'PASSPORT', identityDocumentNumber: '146171983',
  identityPlaceOfIssue: 'Home Office',
  identityIssuingCountry: 'UNITED KINGDOM', identityIssueDate: '2024-04-11', identityExpiryDate: '2034-04-11',
  hasVisa: true, visaType: 'WORK_PERMIT', visaNumber: 'F-146171983', visaIssueDate: '2025-05-17', visaExpiryDate: '2025-06-30',
  employmentStatus: 'Nghề tự do / Freelancer', countryOfBirth: 'UNITED KINGDOM',
  nationality: 'VIETNAM',
  senderRelationship: 'Gia đình (FAMILY)', receivePurpose: 'Chi phí đi lại (TRAVEL EXPENSE)',
  senderName: 'JAY ROBERTS', receivedDate: '2025-06-20', wuUsdAmount: 156.98,
  wuVndAmount: 4_100_000, receivedUsd: 156, receivedVnd: 25_000, appliedRate: 25_500,
  payoutCurrency: 'VND', paidCurrency: 'USD',
};

describe('XlsxWuFormExporterService', () => {
  it('exports ACB with the new WU form layout and preserves its visual assets', async () => {
    const template = unzipSync(await readFile(join(process.cwd(), 'src/assets/wu-acb-form-template.xlsx')));
    const result = await new XlsxWuFormExporterService().export('ACB', dto);
    const exported = unzipSync(result.buffer);
    expect(exported['xl/calcChain.xml']).toBeUndefined();
    expect(exported['xl/externalLinks/externalLink1.xml']).toBeUndefined();
    expect(Object.keys(exported).filter((path) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path)))
      .toEqual(['xl/worksheets/sheet1.xml']);
    for (const path of ['xl/styles.xml', 'xl/theme/theme1.xml', 'xl/media/image1.png', 'xl/media/image2.png', 'xl/drawings/drawing1.xml']) {
      expect(Buffer.from(exported[path])).toEqual(Buffer.from(template[path]));
    }
    const sheet = strFromU8(exported['xl/worksheets/sheet1.xml']);
    const templateSheet = strFromU8(template['xl/worksheets/sheet1.xml']);
    expect((sheet.match(/<row\b/g) ?? [])).toHaveLength((templateSheet.match(/<row\b/g) ?? []).length);
    expect(sheet).toMatch(/<c[^>]*r="D20"[^>]*>[\s\S]*?<v>23<\/v><\/c>/);
    expect(sheet).toContain('275-145-4064');
    expect(sheet).toContain('California');
    expect(sheet).toContain('ALEX ROBERTS');
    expect(sheet).toMatch(/<c[^>]*r="D10"[^>]*><v>156\.98<\/v><\/c>/);
    expect(sheet).toMatch(/<c[^>]*r="G10"[^>]*>[\s\S]*?<t[^>]*>USD<\/t>/);
    expect(sheet).toMatch(/<c[^>]*r="G18"[^>]*>[\s\S]*?<t[^>]*>HOME OFFICE<\/t>/);
    expect(sheet).toMatch(/<c[^>]*r="C20"[^>]*>[\s\S]*?<t[^>]*>Lao động \/ Work permit<\/t>/);
    expect(sheet).toMatch(/<c[^>]*r="J22"[^>]*>[\s\S]*?<t[^>]*>VIETNAM<\/t>/);
    expect(sheet).toMatch(/<c[^>]*r="C35"[^>]*>[\s\S]*?<t[^>]*>275-145-4064<\/t>/);
    expect(sheet).toMatch(/<c[^>]*r="C43"[^>]*>\s*<is><t[^>]*><\/t><\/is><\/c>/);
    expect(strFromU8(exported['xl/workbook.xml'])).toContain('name="PHIẾU ACB (VN)" sheetId="1" r:id="rId1"/>');
    expect((strFromU8(exported['xl/workbook.xml']).match(/<sheet\b/g) ?? [])).toHaveLength(1);
    expect(strFromU8(exported['xl/_rels/workbook.xml.rels'])).not.toContain('calcChain');
    expect(strFromU8(exported['xl/_rels/workbook.xml.rels'])).not.toContain('externalLink');
  });

  it('uses the VND WU amount when Paid Currency is VND on the MSB form', async () => {
    const result = await new XlsxWuFormExporterService().export('MSB', {
      ...dto,
      payoutCurrency: 'USD',
      paidCurrency: 'VND',
    });
    const sheet = strFromU8(unzipSync(result.buffer)['xl/worksheets/sheet6.xml']);
    expect(sheet).toMatch(/<c[^>]*r="D18"[^>]*><v>4100000<\/v><\/c>/);
    expect(sheet).toMatch(/<c[^>]*r="I18"[^>]*>[\s\S]*?<t[^>]*>VND<\/t>/);
  });

  it.each([
    ['ACB', 'VIETNAM', 'D8', 'D7'],
    ['ACB', 'UNITED KINGDOM', 'D8', 'D7'],
    ['MSB', 'VIETNAM', 'G16', 'D14'],
    ['MSB', 'UNITED KINGDOM', 'G16', 'D14'],
  ] as const)('matches the state font to the country font on %s for %s', async (bank, country, stateCell, countryCell) => {
    const result = await new XlsxWuFormExporterService().export(bank, {
      ...dto, identityIssuingCountry: country,
    });
    const entries = unzipSync(result.buffer);
    const sheetPath = Object.keys(entries).find((path) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path))!;
    const sheet = strFromU8(entries[sheetPath]);
    const styles = strFromU8(entries['xl/styles.xml']);
    const formats = styles.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)![1]
      .match(/<xf\b[^>]*(?:\/>|>[\s\S]*?<\/xf>)/g)!;
    const fontId = (address: string) => {
      const cell = sheet.match(new RegExp(`<c\\b[^>]*\\br="${address}"[^>]*>`))![0];
      const styleIndex = Number(cell.match(/\bs="(\d+)"/)?.[1] ?? 0);
      return formats[styleIndex].match(/\bfontId="(\d+)"/)![1];
    };
    expect(fontId(stateCell)).toBe(fontId(countryCell));
    const workbook = XLSX.read(result.buffer, { type: 'buffer' });
    const output = workbook.Sheets[workbook.SheetNames[0]];
    expect(output[stateCell].v).toBe('California');
    if (bank === 'ACB') expect(output.C43?.v ?? '').toBe('');
  });

  it('uses the same new ACB form for Vietnamese identity documents', async () => {
    const result = await new XlsxWuFormExporterService().export('ACB', {
      ...dto,
      identityIssuingCountry: 'Việt Nam',
      nationality: 'VIETNAM',
    });
    expect(Object.keys(unzipSync(result.buffer)).filter((path) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path)))
      .toEqual(['xl/worksheets/sheet1.xml']);
    expect(strFromU8(unzipSync(result.buffer)['xl/workbook.xml']))
      .toContain('name="PHIẾU ACB (VN)" sheetId="1" r:id="rId1"/>');
  });

  it('exports the Vietnamese MSB sheet for CCCD/Vietnam and remains readable by Excel parsers', async () => {
    const result = await new XlsxWuFormExporterService().export('MSB', {
      ...dto,
      identityDocumentType: 'CCCD',
      identityIssuingCountry: 'Việt Nam',
      identityPlaceOfIssue: 'Cục Cảnh sát QLHC về TTXH',
      countryOfBirth: 'Việt Nam',
      nationality: 'Việt Nam',
      hasVisa: false,
      visaType: undefined,
      visaNumber: undefined,
      visaIssueDate: undefined,
      visaExpiryDate: undefined,
    });
    const exported = unzipSync(result.buffer);
    expect(Object.keys(exported).filter((path) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path)))
      .toEqual(['xl/worksheets/sheet5.xml']);
    expect(strFromU8(exported['xl/workbook.xml']))
      .toContain('name="PHIẾU MSB (vn)" sheetId="8" r:id="rId5"/>');
    expect(XLSX.read(result.buffer, { type: 'buffer' }).SheetNames).toEqual(['PHIẾU MSB (vn)']);
  });

  it.each(['ACB', 'MSB'] as const)('creates a readable %s workbook with XML special characters', async (bank) => {
    const result = await new XlsxWuFormExporterService().export(bank, {
      ...dto,
      customerName: 'NGUYEN A & B <TEST>',
      senderName: 'O\'NEIL & FAMILY',
      currentAddress: '12 A&B <WARD>',
    });
    const workbook = XLSX.read(result.buffer, { type: 'buffer' });
    expect(workbook.SheetNames).toHaveLength(1);
    expect(result.filename).toBe(`WU-${bank}-${dto.mtcn}.xlsx`);
  });

  it('writes place, issuing country, nationality and country of birth to their MSB cells', async () => {
    const result = await new XlsxWuFormExporterService().export('MSB', {
      ...dto,
      countryOfBirth: 'UNITED KINGDOM',
      nationality: 'VIETNAM',
    });
    const sheet = strFromU8(unzipSync(result.buffer)['xl/worksheets/sheet6.xml']);
    expect(sheet).toMatch(/<c[^>]*r="C33"[^>]*>[\s\S]*?<t[^>]*>HOME OFFICE<\/t>/);
    expect(sheet).toMatch(/<c[^>]*r="G33"[^>]*>[\s\S]*?<t[^>]*>UNITED KINGDOM<\/t>/);
    expect(sheet).toMatch(/<c[^>]*r="C35"[^>]*>[\s\S]*?<t[^>]*>VIETNAM<\/t>/);
    expect(sheet).toMatch(/<c[^>]*r="G35"[^>]*>[\s\S]*?<t[^>]*>UNITED KINGDOM<\/t>/);
  });
});
