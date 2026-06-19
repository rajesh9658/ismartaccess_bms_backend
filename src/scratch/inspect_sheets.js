const XLSX = require('xlsx');
const path = require('path');

const files = [
  'DG_Summary.xlsx',
  'DG_Parameters.xlsx'
];

const basePath = path.join(__dirname, '..', '..');

files.forEach(f => {
  try {
    const filePath = path.join(basePath, f);
    const workbook = XLSX.readFile(filePath);
    console.log(`\n================= File: ${f} =================`);
    workbook.SheetNames.forEach(sheetName => {
      const sheet = workbook.Sheets[sheetName];
      const data = XLSX.utils.sheet_to_json(sheet, {header: 1});
      console.log(`Sheet: ${sheetName}`);
      console.log('First 30 rows:');
      data.slice(0, 30).forEach((row, idx) => {
        console.log(`Row ${idx + 1}:`, row);
      });
    });
  } catch (err) {
    console.error(`Error reading ${f}:`, err.message);
  }
});
