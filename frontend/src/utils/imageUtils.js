
/**
 * Compresses and resizes an image file using HTML5 Canvas
 * @param {File} file - The image file to compress
 * @param {Object} options - Compression options
 * @param {number} options.maxWidth - Maximum width (default: 1920)
 * @param {number} options.maxHeight - Maximum height (default: 1920)
 * @param {number} options.quality - JPEG quality 0-1 (default: 0.8)
 * @returns {Promise<string>} - Resolves with Base64 string of compressed image
 */
export const compressImage = (file, options = {}) => {
    const {
        maxWidth = 1400,
        maxHeight = 1400,
        quality = 0.78,
        preferWebp = true,
    } = options;

    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (event) => {
            const img = new Image();
            img.src = event.target.result;
            img.onload = () => {
                let width = img.width;
                let height = img.height;

                // Calculate new dimensions
                if (width > height) {
                    if (width > maxWidth) {
                        height = Math.round((height * maxWidth) / width);
                        width = maxWidth;
                    }
                } else {
                    if (height > maxHeight) {
                        width = Math.round((width * maxHeight) / height);
                        height = maxHeight;
                    }
                }

                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;

                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);

                if (preferWebp) {
                    const webpData = canvas.toDataURL('image/webp', quality);
                    if (webpData.startsWith('data:image/webp')) {
                        resolve(webpData);
                        return;
                    }
                }

                const jpegData = canvas.toDataURL('image/jpeg', quality);
                resolve(jpegData);
            };
            img.onerror = (error) => reject(error);
        };
        reader.onerror = (error) => reject(error);
    });
};
