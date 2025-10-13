/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/


import React, { useState, useCallback, useEffect, useRef, MouseEvent } from 'react';
import { DropZone } from './components/DropZone';
import { ImageDisplay } from './components/ImageDisplay';
import { PixelDissolve } from './components/PixelDissolve';
import { StatusBar } from './components/StatusBar';
import { SelectionAnimator } from './components/SelectionAnimator';
import { FilterControls } from './components/FilterControls';
import type { Rect, HistoryStep, ImageDescription, FilterType } from './types';
import { AppState } from './types';
import { cropImage, applyFilterToImage } from './utils/imageUtils';
import { serviceEnhance } from './utils/serviceEnhance';
import { serviceDescribeImage } from './utils/serviceDescribeImage';
import { generateZoomGif } from './utils/gifGenerator';
import { serviceFindMostDetailedArea } from './utils/serviceFindMostDetailedArea';

interface EnhancementJob {
  originalRect: Rect;
  canvasWithSelectionDataUrl: string;
  pixelatedSrc: string;
  screenRect: Rect;
}

const App: React.FC = () => {
  // --- FEATURE FLAG ---
  // Set to true to use a fixed-size selection box (click to select).
  // Set to false to use a draggable selection box (click and drag to select).
  const useFixedSelectionBox = true;
  const fixedSelectionSizePercentage = 0.125; // e.g., 0.25 for 25% of image dimensions. Only used if useFixedSelectionBox is true.

  const [appState, setAppState] = useState<AppState>(AppState.LOADING);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [pixelatedImageSrc, setPixelatedImageSrc] = useState<string | null>(null);
  const [enhancedImageSrc, setEnhancedImageSrc] = useState<string | null>(null);
  const [finalImageSrc, setFinalImageSrc] = useState<string | null>(null);

  const [history, setHistory] = useState<HistoryStep[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [newHistoryEntryData, setNewHistoryEntryData] = useState<{description: ImageDescription, originalRect: Rect} | null>(null);

  const [enhancementJob, setEnhancementJob] = useState<EnhancementJob | null>(null);
  const [finalEnhancementRect, setFinalEnhancementRect] = useState<Rect | null>(null);
  const [displaySelection, setDisplaySelection] = useState<Rect | null>(null);
  const [isGeneratingGif, setIsGeneratingGif] = useState<boolean>(false);
  const [showBananaBanner, setShowBananaBanner] = useState<boolean>(false);
  const [hasFoundBanana, setHasFoundBanana] = useState<boolean>(false);
  const [autoZoomEnabled, setAutoZoomEnabled] = useState<boolean>(true);
  const [activeFilter, setActiveFilter] = useState<FilterType>('none');
  
  const containerRef = useRef<HTMLDivElement>(null);
  const imageObjectURLRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadInitialImage = useCallback(async () => {
    if (imageObjectURLRef.current) {
      URL.revokeObjectURL(imageObjectURLRef.current);
      imageObjectURLRef.current = null;
    }

    setAppState(AppState.LOADING);
    try {
      const response = await fetch('https://www.gstatic.com/aistudio/starter-apps/enhance/living_room.png');
      if (!response.ok) {
        throw new Error(`Failed to fetch initial image: ${response.statusText}`);
      }
      const blob = await response.blob();
      const objectURL = URL.createObjectURL(blob);
      imageObjectURLRef.current = objectURL;

      const img = new Image();
      img.onload = () => {
        const newStep: HistoryStep = { imageSrc: objectURL, description: null, originalRect: null };
        setHistory([newStep]);
        setHistoryIndex(0);
        setImage(img);
        setFinalImageSrc(objectURL);
        setDisplaySelection(null);
        setAppState(AppState.LOADED);
      };
      img.onerror = () => {
        console.error("Image failed to load from object URL.");
        setAppState(AppState.IDLE);
        if (imageObjectURLRef.current) {
          URL.revokeObjectURL(imageObjectURLRef.current);
          imageObjectURLRef.current = null;
        }
      };
      img.src = objectURL;
    } catch (error) {
      console.error("Failed to load initial image:", error);
      setAppState(AppState.IDLE);
    }
  }, []);
  
  const resetState = useCallback(() => {
    setEnhancementJob(null);
    setFinalEnhancementRect(null);
    setHistory([]);
    setHistoryIndex(-1);
    setNewHistoryEntryData(null);
    setDisplaySelection(null);
    setShowBananaBanner(false);
    setAutoZoomEnabled(true);
    setActiveFilter('none');
    loadInitialImage();
  }, [loadInitialImage]);

  useEffect(() => {
    loadInitialImage();
    
    return () => {
      if (imageObjectURLRef.current) {
        URL.revokeObjectURL(imageObjectURLRef.current);
      }
    };
  }, [loadInitialImage]);


  const handleFileDrop = useCallback((file: File) => {
    if (imageObjectURLRef.current) {
      URL.revokeObjectURL(imageObjectURLRef.current);
      imageObjectURLRef.current = null;
    }
    
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const newImageSrc = e.target?.result as string;
          const newStep: HistoryStep = { imageSrc: newImageSrc, description: null, originalRect: null };
          setHistory([newStep]);
          setHistoryIndex(0);
          setImage(img);
          setFinalImageSrc(newImageSrc);
          setEnhancementJob(null);
          setFinalEnhancementRect(null);
          setDisplaySelection(null);
          setShowBananaBanner(false);
          setActiveFilter('none');
          setAppState(AppState.LOADED);
        };
        img.src = e.target?.result as string;
      };
      reader.readAsDataURL(file);
    }
  }, []);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFileDrop(e.target.files[0]);
    }
  };

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handleSelection = useCallback(async (originalRect: Rect, screenRect: Rect, canvasWithSelectionDataUrl: string) => {
    if (!image) return;

    // If we are not at the head of history, a new selection creates a new branch.
    // We truncate the "redo" history here to ensure the new step is added correctly
    // and that runEnhancementJob gets the correct history.
    if (historyIndex < history.length - 1) {
      const newHistory = history.slice(0, historyIndex + 1);
      setHistory(newHistory);
    }

    setAppState(AppState.ENHANCING);
    
    const aspectRatio = originalRect.w / originalRect.h;
    const padding = 0.05;
    const maxWidth = window.innerWidth * (1 - padding);
    const maxHeight = window.innerHeight * (1 - padding);

    let targetWidth = maxWidth;
    let targetHeight = targetWidth / aspectRatio;

    if (targetHeight > maxHeight) {
        targetHeight = maxHeight;
        targetWidth = targetHeight * aspectRatio;
    }
    
    setFinalEnhancementRect({
        w: targetWidth,
        h: targetHeight,
        x: (window.innerWidth - targetWidth) / 2,
        y: (window.innerHeight - targetHeight) / 2,
    });

    const imageToProcess = await applyFilterToImage(image, activeFilter);
    const pixelatedSrc = await cropImage(imageToProcess, originalRect, originalRect.w, originalRect.h, true);
    
    setEnhancementJob({
      originalRect,
      canvasWithSelectionDataUrl,
      pixelatedSrc,
      screenRect,
    });

  }, [image, history, historyIndex, activeFilter]);

  const runEnhancementJob = useCallback(async () => {
    if (!enhancementJob || !image) return;
    
    const { originalRect, canvasWithSelectionDataUrl, pixelatedSrc } = enhancementJob;

    try {
        const descriptionHistory = history.slice(0, historyIndex + 1).map(h => h.description).filter((d): d is ImageDescription => d !== null);
        const description = await serviceDescribeImage(canvasWithSelectionDataUrl, descriptionHistory);
        
        setNewHistoryEntryData({ description, originalRect });

        const imageToProcess = await applyFilterToImage(image, activeFilter);

        // Calculate padded rect for enhancement context
        const sourceImageWidth = imageToProcess.naturalWidth;
        const sourceImageHeight = imageToProcess.naturalHeight;
        const padding = 0.25; // 25% padding

        const paddedX = originalRect.x - originalRect.w * padding;
        const paddedY = originalRect.y - originalRect.h * padding;
        const paddedW = originalRect.w * (1 + 2 * padding);
        const paddedH = originalRect.h * (1 + 2 * padding);

        const finalPaddedX = Math.max(0, paddedX);
        const finalPaddedY = Math.max(0, paddedY);
        const finalPaddedX2 = Math.min(sourceImageWidth, paddedX + paddedW);
        const finalPaddedY2 = Math.min(sourceImageHeight, paddedY + paddedH);

        const paddedRect = {
            x: finalPaddedX,
            y: finalPaddedY,
            w: finalPaddedX2 - finalPaddedX,
            h: finalPaddedY2 - finalPaddedY,
        };
        
        // Crop with padding for enhancement
        const aspect = paddedRect.h / paddedRect.w;
        const targetWidth = 512 * (1.+padding);
        const targetHeight = Math.round(targetWidth * aspect);
        const croppedForEnhancement = await cropImage(imageToProcess, paddedRect, targetWidth, targetHeight, false);

        const { imageSrc: enhancedPaddedSrc, foundTheBanana } = await serviceEnhance(croppedForEnhancement, [...descriptionHistory.map(d=>d.prompt), description.prompt], hasFoundBanana);
        
        if (foundTheBanana) {
            setShowBananaBanner(true);
            setHasFoundBanana(true);
        }

        // Load the enhanced padded image to perform the final crop
        const enhancedPaddedImage = await new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = "anonymous";
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = enhancedPaddedSrc;
        });

        // Calculate the crop area within the enhanced padded image that corresponds to the original selection
        const finalCropRect = {
            x: enhancedPaddedImage.naturalWidth * ((originalRect.x - paddedRect.x) / paddedRect.w),
            y: enhancedPaddedImage.naturalHeight * ((originalRect.y - paddedRect.y) / paddedRect.h),
            w: enhancedPaddedImage.naturalWidth * (originalRect.w / paddedRect.w),
            h: enhancedPaddedImage.naturalHeight * (originalRect.h / paddedRect.h),
        };

        // Perform the final crop to the original selection aspect ratio at a higher resolution
        const finalImageWidth = 1024;
        const finalImageHeight = Math.round(finalImageWidth * (originalRect.h / originalRect.w));
        
        const enhancedSrc = await cropImage(enhancedPaddedImage, finalCropRect, finalImageWidth, finalImageHeight, false);

        setPixelatedImageSrc(pixelatedSrc);
        setEnhancedImageSrc(enhancedSrc);
        setAppState(AppState.ENHANCED);

    } catch (error) {
        console.error("Enhancement process failed:", error);
        const imageToProcess = await applyFilterToImage(image, activeFilter);
        const fallbackSrc = await cropImage(imageToProcess, originalRect, originalRect.w * 2, originalRect.h * 2, false);
        setPixelatedImageSrc(pixelatedSrc);
        setEnhancedImageSrc(fallbackSrc);
        setAppState(AppState.ENHANCED);
    } finally {
        setEnhancementJob(null);
    }
  }, [enhancementJob, image, history, historyIndex, hasFoundBanana, activeFilter]);
  
  const getScreenRectForOriginalRect = useCallback((originalRect: Rect): Rect => {
    if (!image || !containerRef.current) return { x: 0, y: 0, w: 0, h: 0 };
    const { width: containerWidth, height: containerHeight } = containerRef.current.getBoundingClientRect();
    
    const containerAspect = containerWidth / containerHeight;
    const imageAspect = image.naturalWidth / image.naturalHeight;
    
    let dWidth, dHeight, offsetX, offsetY;

    if (containerAspect > imageAspect) {
      dHeight = containerHeight;
      dWidth = dHeight * imageAspect;
    } else {
      dWidth = containerWidth;
      dHeight = dWidth / imageAspect;
    }
    
    offsetX = (containerWidth - dWidth) / 2;
    offsetY = (containerHeight - dHeight) / 2;
    const scale = dWidth / image.naturalWidth;
    
    return {
        x: originalRect.x * scale + offsetX,
        y: originalRect.y * scale + offsetY,
        w: originalRect.w * scale,
        h: originalRect.h * scale,
    };
  }, [image]);

  const handleAutoZoom = useCallback(async (currentImage: HTMLImageElement) => {
    if (!currentImage) return;
    setAppState(AppState.ANALYZING_FOR_ZOOM);
    try {
        const imageToProcess = await applyFilterToImage(currentImage, activeFilter);
        const imageDataUrl = imageToProcess.src;
        const detailedAreaRect = await serviceFindMostDetailedArea(imageDataUrl);

        // Clamp values to be within image bounds
        detailedAreaRect.x = Math.max(0, detailedAreaRect.x);
        detailedAreaRect.y = Math.max(0, detailedAreaRect.y);
        detailedAreaRect.w = Math.min(detailedAreaRect.w, imageToProcess.naturalWidth - detailedAreaRect.x);
        detailedAreaRect.h = Math.min(detailedAreaRect.h, imageToProcess.naturalHeight - detailedAreaRect.y);

        const screenRect = getScreenRectForOriginalRect(detailedAreaRect);

        const canvas = document.createElement('canvas');
        canvas.width = imageToProcess.naturalWidth;
        canvas.height = imageToProcess.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error("Canvas context not available");
        ctx.drawImage(imageToProcess, 0, 0);
        ctx.strokeStyle = '#39FF14';
        ctx.lineWidth = 8;
        ctx.strokeRect(detailedAreaRect.x, detailedAreaRect.y, detailedAreaRect.w, detailedAreaRect.h);
        const canvasWithSelectionDataUrl = canvas.toDataURL('image/png');

        setDisplaySelection(detailedAreaRect);
        await new Promise(resolve => setTimeout(resolve, 1000));

        await handleSelection(detailedAreaRect, screenRect, canvasWithSelectionDataUrl);

    } catch (error) {
        console.error("Auto-zoom failed:", error);
        setAppState(AppState.LOADED); // Revert state on failure
        setAutoZoomEnabled(false); // Disable to prevent loops
    }
  }, [getScreenRectForOriginalRect, handleSelection, activeFilter]);

  const handleEnhancementComplete = useCallback(() => {
    if (enhancedImageSrc && newHistoryEntryData) {
        const newStep: HistoryStep = {
            imageSrc: enhancedImageSrc,
            description: newHistoryEntryData.description,
            originalRect: newHistoryEntryData.originalRect,
        };

        const newHistory = history.slice(0, historyIndex + 1);
        setHistory([...newHistory, newStep]);
        setHistoryIndex(newHistory.length);

        const newImage = new Image();
        newImage.onload = () => {
            setImage(newImage);
            setFinalImageSrc(enhancedImageSrc);
            setEnhancedImageSrc(null);
            setFinalEnhancementRect(null);
            setNewHistoryEntryData(null);
            setDisplaySelection(null);
            setAppState(AppState.LOADED);

            if (autoZoomEnabled) {
                setTimeout(() => {
                    handleAutoZoom(newImage);
                }, 500);
            }
        }
        newImage.src = enhancedImageSrc;
    }
  }, [enhancedImageSrc, newHistoryEntryData, history, historyIndex, autoZoomEnabled, handleAutoZoom]);

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileDrop(e.dataTransfer.files[0]);
      e.dataTransfer.clearData();
    }
  };

  const handleUndo = useCallback(() => {
    if (historyIndex <= 0 || appState === AppState.ENHANCING || appState === AppState.ANALYZING_FOR_ZOOM || isGeneratingGif) return;
    const newIndex = historyIndex - 1;
    setHistoryIndex(newIndex);
    
    const nextStep = history[newIndex + 1];
    setDisplaySelection(nextStep?.originalRect || null);

    const newImageSrc = history[newIndex].imageSrc;
    const img = new Image();
    img.onload = () => {
      setImage(img);
      setFinalImageSrc(newImageSrc);
    };
    img.src = newImageSrc;
  }, [history, historyIndex, appState, isGeneratingGif]);

  const handleRedo = useCallback(() => {
    if (historyIndex >= history.length - 1 || appState === AppState.ENHANCING || appState === AppState.ANALYZING_FOR_ZOOM || isGeneratingGif) return;
    const newIndex = historyIndex + 1;
    setHistoryIndex(newIndex);

    const nextStep = history[newIndex + 1];
    setDisplaySelection(nextStep?.originalRect || null);

    const newImageSrc = history[newIndex].imageSrc;
    const img = new Image();
    img.onload = () => {
      setImage(img);
      setFinalImageSrc(newImageSrc);
    };
    img.src = newImageSrc;
  }, [history, historyIndex, appState, isGeneratingGif]);

  const handleRegenerate = useCallback(async () => {
    if (historyIndex <= 0 || appState === AppState.ENHANCING || appState === AppState.ANALYZING_FOR_ZOOM || isGeneratingGif) return;

    setAppState(AppState.ENHANCING);
    
    const previousStep = history[historyIndex - 1];
    const currentStep = history[historyIndex];
    const originalRect = currentStep.originalRect;

    if (!originalRect) {
        setAppState(AppState.LOADED);
        return;
    }

    const sourceImage = new Image();
    sourceImage.crossOrigin = "anonymous";
    sourceImage.onload = async () => {
      try {
        const imageToProcess = await applyFilterToImage(sourceImage, activeFilter);
        const descriptionHistory = history.slice(0, historyIndex).map(h => h.description).filter((d): d is ImageDescription => d !== null);
        
        const croppedForDescription = await cropImage(imageToProcess, originalRect, originalRect.w, originalRect.h, false);
        const description = await serviceDescribeImage(croppedForDescription, descriptionHistory);
        
        const sourceImageWidth = imageToProcess.naturalWidth;
        const sourceImageHeight = imageToProcess.naturalHeight;
        const padding = 0.5;

        const paddedX = originalRect.x - originalRect.w * padding;
        const paddedY = originalRect.y - originalRect.h * padding;
        const paddedW = originalRect.w * (1 + 2 * padding);
        const paddedH = originalRect.h * (1 + 2 * padding);

        const finalPaddedX = Math.max(0, paddedX);
        const finalPaddedY = Math.max(0, paddedY);
        const finalPaddedX2 = Math.min(sourceImageWidth, paddedX + paddedW);
        const finalPaddedY2 = Math.min(sourceImageHeight, paddedY + paddedH);

        const paddedRect = {
            x: finalPaddedX,
            y: finalPaddedY,
            w: finalPaddedX2 - finalPaddedX,
            h: finalPaddedY2 - finalPaddedY,
        };

        const aspect = paddedRect.h / paddedRect.w;
        const targetWidth = 512;
        const targetHeight = Math.round(targetWidth * aspect);
        const croppedForEnhancement = await cropImage(imageToProcess, paddedRect, targetWidth, targetHeight, false);
        
        const { imageSrc: enhancedPaddedSrc, foundTheBanana } = await serviceEnhance(croppedForEnhancement, [...descriptionHistory.map(d=>d.prompt), description.prompt], hasFoundBanana);

        if (foundTheBanana) {
            setShowBananaBanner(true);
            setHasFoundBanana(true);
        }

        const enhancedPaddedImage = await new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = "anonymous";
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = enhancedPaddedSrc;
        });

        const finalCropRect = {
            x: enhancedPaddedImage.naturalWidth * ((originalRect.x - paddedRect.x) / paddedRect.w),
            y: enhancedPaddedImage.naturalHeight * ((originalRect.y - paddedRect.y) / paddedRect.h),
            w: enhancedPaddedImage.naturalWidth * (originalRect.w / paddedRect.w),
            h: enhancedPaddedImage.naturalHeight * (originalRect.h / paddedRect.h),
        };

        const finalImageWidth = 1024;
        const finalImageHeight = Math.round(finalImageWidth * (originalRect.h / originalRect.w));
        
        const enhancedSrc = await cropImage(enhancedPaddedImage, finalCropRect, finalImageWidth, finalImageHeight, false);

        const newStep: HistoryStep = {
            imageSrc: enhancedSrc,
            description,
            originalRect,
        };

        const newHistory = [...history.slice(0, historyIndex), newStep];
        setHistory(newHistory);
        setDisplaySelection(null);

        const newImage = new Image();
        newImage.onload = () => {
            setImage(newImage);
            setFinalImageSrc(enhancedSrc);
            setAppState(AppState.LOADED);
        };
        newImage.src = enhancedSrc;

      } catch (error) {
        console.error("Regeneration failed:", error);
        setAppState(AppState.LOADED);
      }
    };
    sourceImage.src = previousStep.imageSrc;
  }, [history, historyIndex, appState, isGeneratingGif, hasFoundBanana, activeFilter]);

  const handleExportGif = useCallback(async () => {
    if (historyIndex < 1) return;
    setIsGeneratingGif(true);
    try {
      const blob = await generateZoomGif(history.slice(0, historyIndex + 1));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'enhancement-zoom.gif';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Failed to generate GIF:", error);
    } finally {
      setIsGeneratingGif(false);
    }
  }, [history, historyIndex]);


  const stopPropagation = (ev:MouseEvent<HTMLElement>)=>{
    ev.stopPropagation();
  }
  
  const isActionDisabled = appState === AppState.ENHANCING || appState === AppState.ANALYZING_FOR_ZOOM || isGeneratingGif;
  const filterCss = activeFilter === 'none' ? 'none' : `${activeFilter}(1)`;

  return (
    <div 
      ref={containerRef}
      className="fixed inset-0 bg-black flex flex-col items-center justify-center p-4"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {showBananaBanner && (
        <div className="absolute top-0 left-0 right-0 bg-yellow-400 text-black text-center p-2 z-20 font-bold text-lg animate-pulse flex items-center justify-center">
          <span>🍌 YOU FOUND THE NANO BANANA! 🍌</span>
          <button 
            onClick={() => setShowBananaBanner(false)} 
            className="absolute right-4 text-black hover:text-gray-700 text-2xl font-bold leading-none"
            aria-label="Dismiss"
          >
            &times;
          </button>
        </div>
      )}
      {appState === AppState.IDLE && <DropZone />}
      
      <div className="w-full h-full flex items-center justify-center relative">
        {finalImageSrc && ![AppState.ENHANCED, AppState.ENHANCING].includes(appState) && (
          <ImageDisplay
            imageSrc={finalImageSrc}
            onSelect={handleSelection}
            isEnhancing={appState === AppState.ENHANCING || appState === AppState.ANALYZING_FOR_ZOOM || isGeneratingGif}
            historicalSelection={displaySelection}
            useFixedSelectionBox={useFixedSelectionBox}
            fixedSelectionSizePercentage={fixedSelectionSizePercentage}
            filterCss={filterCss}
          />
        )}
      </div>

      {enhancementJob && appState === AppState.ENHANCING && finalEnhancementRect && (
          <SelectionAnimator
              rect={enhancementJob.screenRect}
              finalRect={finalEnhancementRect}
              src={enhancementJob.pixelatedSrc}
              onComplete={runEnhancementJob}
          />
      )}

      {appState === AppState.ENHANCED && pixelatedImageSrc && enhancedImageSrc && finalEnhancementRect && (
        <div 
          className="absolute"
          style={{
            top: `${finalEnhancementRect.y}px`,
            left: `${finalEnhancementRect.x}px`,
            width: `${finalEnhancementRect.w}px`,
            height: `${finalEnhancementRect.h}px`,
            filter: filterCss,
          }}
        >
          <PixelDissolve
            lowResSrc={pixelatedImageSrc}
            highResSrc={enhancedImageSrc}
            onComplete={handleEnhancementComplete}
          />
        </div>
      )}

      {appState === AppState.LOADED && history.length >= 1 && (
        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 bg-black/50 p-2 rounded-md border border-green-500/60">
          <button 
            onClick={handleUndo}
            onMouseDownCapture={stopPropagation}
            disabled={historyIndex <= 0 || isActionDisabled} 
            className="px-3 py-1 text-green-400 disabled:text-gray-500 disabled:cursor-not-allowed hover:enabled:bg-green-500/20 rounded transition-colors" aria-label="Undo"
          >
            &lt;
          </button>
          <span className="text-xs w-24 text-center">Step: {historyIndex + 1} / {history.length}</span>
          <button 
            onClick={handleRedo} 
            onMouseDownCapture={stopPropagation}
            disabled={historyIndex >= history.length - 1 || isActionDisabled} 
            className="px-3 py-1 text-green-400 disabled:text-gray-500 disabled:cursor-not-allowed hover:enabled:bg-green-500/20 rounded transition-colors" aria-label="Redo"
          >
            &gt;
          </button>
          <button 
            onClick={handleRegenerate} 
            onMouseDownCapture={stopPropagation}
            disabled={historyIndex <= 0 || isActionDisabled} 
            className="px-3 py-1 text-green-400 disabled:text-gray-500 disabled:cursor-not-allowed hover:enabled:bg-green-500/20 rounded transition-colors"
          >
            Re-gen
          </button>
          <button 
            onClick={handleExportGif} 
            onMouseDownCapture={stopPropagation}
            disabled={historyIndex < 1 || isActionDisabled} 
            className="px-3 py-1 text-green-400 disabled:text-gray-500 disabled:cursor-not-allowed hover:enabled:bg-green-500/20 rounded transition-colors"
          >
            {isGeneratingGif ? 'Generating...' : 'Export GIF'}
          </button>
          <FilterControls 
            activeFilter={activeFilter}
            onFilterChange={setActiveFilter}
            disabled={isActionDisabled}
          />
          <div className="flex items-center gap-1 border-l border-green-500/30 pl-2">
            <label htmlFor="auto-zoom-toggle" className="text-xs text-green-400 cursor-pointer select-none">Auto-Zoom</label>
            <button
                id="auto-zoom-toggle"
                role="switch"
                aria-checked={autoZoomEnabled}
                onClick={() => setAutoZoomEnabled(!autoZoomEnabled)}
                onMouseDownCapture={stopPropagation}
                disabled={isActionDisabled}
                className={`relative inline-flex h-4 w-8 items-center rounded-full transition-colors disabled:opacity-50 ${autoZoomEnabled ? 'bg-green-500' : 'bg-gray-600'}`}
            >
                <span className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${autoZoomEnabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
            </button>
          </div>
          <button 
            onClick={resetState}
            onMouseDownCapture={stopPropagation}
            disabled={isActionDisabled}
            className="px-3 py-1 text-green-400 hover:enabled:bg-green-500/20 rounded transition-colors disabled:text-gray-500 disabled:cursor-not-allowed"
          >
            Reset
          </button>
        </div>
      )}

      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileSelect}
        style={{ display: 'none' }}
        accept="image/*"
      />
      <StatusBar 
        state={appState} 
        useFixedSelectionBox={useFixedSelectionBox}
        isInitialState={history.length <= 1}
        onUploadClick={handleUploadClick}
      />
    </div>
  );
};

export default App;
