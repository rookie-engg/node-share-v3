import { execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import os from 'os';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

try {
    console.info('Building UI assets...');
    execSync('npm run build-ui', { stdio: 'inherit', cwd: __dirname });

    console.info('Packaging desktop distributions via electron-builder...');
    
    let targets = '';
    if (os.platform() === 'darwin') {
        targets = '-m';
    } else if (os.platform() === 'win32') {
        targets = '-w';
    } else {
        // We are on Linux/WSL. Check if wine is available for Windows cross-compilation
        let hasWine = false;
        try {
            execSync('which wine', { stdio: 'ignore' });
            hasWine = true;
        } catch {}

        if (hasWine) {
            targets = '-wl';
        } else {
            console.warn('\n⚠️  WARNING: "wine" is not installed. Skipping Windows cross-compilation target.');
            console.warn('👉 To build Windows installers from Linux/WSL, run: sudo apt-get update && sudo apt-get install -y wine\n');
            targets = '-l';
        }
    }

    console.info(`Detected platform: ${os.platform()}. Packaging flags: ${targets}`);
    execSync(`npx --yes electron-builder --projectDir packages/main ${targets}`, { stdio: 'inherit', cwd: __dirname });

    console.info('Packaging completed successfully. Output binaries are saved in the release/ folder.');
} catch (error) {
    console.error('Packaging failed:', error.message);
    process.exit(1);
}
