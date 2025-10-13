/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

import { GoogleGenAI, Type } from "@google/genai";
import { extractJson } from './extractJson';
import type { Rect } from '../types';

const dataUrlToBlob = (dataUrl: string): {mimeType: string, data: string} => {
    const parts = dataUrl.split(',');
    const mimeType = parts[0].match(/:(.*?);/)?.[1] || 'image/png';
    const data = parts[1];
    return { mimeType, data };
}

export const serviceFindMostDetailedArea = async (imageDataUrl: string): Promise<Rect> => {
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    const { mimeType, data: base64Data } = dataUrlToBlob(imageDataUrl);

    if (!base64Data) {
        throw new Error("Invalid image data URL provided to serviceFindMostDetailedArea.");
    }
    
    const imagePart = {
        inlineData: {
            mimeType,
            data: base64Data,
        },
    };
    
    const textPart = {
        text: `Analyze the provided image and identify the single most visually detailed or interesting rectangular area. This could be a focal point, an area with complex textures, or a region with significant information.

Your response MUST be a JSON object containing the coordinates of this rectangle. The coordinates should be absolute pixel values.

The JSON object must follow this format:
{
  "x": number,
  "y": number,
  "w": number,
  "h": number
}
- x: The x-coordinate of the top-left corner.
- y: The y-coordinate of the top-left corner.
- w: The width of the rectangle.
- h: The height of the rectangle.

Ensure the rectangle has an aspect ratio between 1:2 and 2:1, and its area is between 10% and 30% of the total image area. Do not select the entire image.`
    };

    const responseSchema = {
        type: Type.OBJECT,
        properties: {
            x: { type: Type.NUMBER },
            y: { type: Type.NUMBER },
            w: { type: Type.NUMBER },
            h: { type: Type.NUMBER },
        },
        required: ['x', 'y', 'w', 'h'],
    };

    try {
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: { parts: [imagePart, textPart] },
            config: {
                responseMimeType: "application/json",
                responseSchema,
            }
        });
        const text = response.text.trim();
        const data = extractJson<Rect>(text);
        
        if (!data) {
            throw new Error("Failed to parse Rect from model response.");
        }
        return data;
    } catch (error) {
        console.error("Error finding most detailed area:", error);
        throw error;
    }
};