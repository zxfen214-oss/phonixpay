import { useState } from 'react';
import { Plus, Trash2, GripVertical, Type, Image, Minus, Square, Code, ChevronUp, ChevronDown, Sparkles } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { triggerHaptic } from '@/lib/haptics';

export interface DesignBlock {
  id: string;
  type: 'text' | 'image' | 'divider' | 'spacer' | 'banner' | 'html';
  content: string;
  styles: Record<string, string>;
}

interface CheckoutDesignEditorProps {
  blocks: DesignBlock[];
  onChange: (blocks: DesignBlock[]) => void;
  customCss: string;
  onCssChange: (css: string) => void;
}

const BLOCK_TYPES = [
  { type: 'banner' as const, icon: Sparkles, label: 'Banner' },
  { type: 'text' as const, icon: Type, label: 'Text' },
  { type: 'image' as const, icon: Image, label: 'Image' },
  { type: 'divider' as const, icon: Minus, label: 'Divider' },
  { type: 'spacer' as const, icon: Square, label: 'Spacer' },
  { type: 'html' as const, icon: Code, label: 'Custom Code' },
];

const generateId = () => Math.random().toString(36).slice(2, 10);

const getDefaultBlock = (type: DesignBlock['type']): DesignBlock => {
  const base = { id: generateId(), type, styles: {} };
  switch (type) {
    case 'banner':
      return { ...base, content: '🎉 Limited Time Offer!', styles: { backgroundColor: '#fef3c7', color: '#92400e', padding: '12px', textAlign: 'center', fontWeight: 'bold', borderRadius: '8px', fontSize: '14px' } };
    case 'text':
      return { ...base, content: 'Your text here', styles: { color: '#333', fontSize: '14px', textAlign: 'left', padding: '8px 0' } };
    case 'image':
      return { ...base, content: '', styles: { width: '100%', borderRadius: '8px', maxHeight: '200px' } };
    case 'divider':
      return { ...base, content: '', styles: { borderColor: '#e5e5e5', borderWidth: '1px', margin: '16px 0' } };
    case 'spacer':
      return { ...base, content: '', styles: { height: '24px' } };
    case 'html':
      return { ...base, content: '<div style="padding:8px;">Custom HTML here</div>', styles: {} };
  }
};

export const blocksToHtml = (blocks: DesignBlock[]): string => {
  return blocks.map(block => {
    const style = Object.entries(block.styles).map(([k, v]) => `${k.replace(/([A-Z])/g, '-$1').toLowerCase()}:${v}`).join(';');
    switch (block.type) {
      case 'banner':
        return `<div style="${style}">${block.content}</div>`;
      case 'text':
        return `<p style="${style}">${block.content}</p>`;
      case 'image':
        return block.content ? `<img src="${block.content}" style="${style}" alt=""/>` : '';
      case 'divider':
        return `<hr style="${style}"/>`;
      case 'spacer':
        return `<div style="${style}"></div>`;
      case 'html':
        return block.content;
      default:
        return '';
    }
  }).filter(Boolean).join('\n');
};

export const htmlToBlocks = (html: string): DesignBlock[] => {
  if (!html || html.trim() === '') return [];
  // For existing custom HTML, wrap it in a single html block
  return [{ id: generateId(), type: 'html', content: html, styles: {} }];
};

export const CheckoutDesignEditor = ({ blocks, onChange, customCss, onCssChange }: CheckoutDesignEditorProps) => {
  const [expandedBlock, setExpandedBlock] = useState<string | null>(null);
  const [showCssEditor, setShowCssEditor] = useState(false);

  const addBlock = (type: DesignBlock['type']) => {
    triggerHaptic('light');
    onChange([...blocks, getDefaultBlock(type)]);
  };

  const removeBlock = (id: string) => {
    triggerHaptic('medium');
    onChange(blocks.filter(b => b.id !== id));
    if (expandedBlock === id) setExpandedBlock(null);
  };

  const updateBlock = (id: string, updates: Partial<DesignBlock>) => {
    onChange(blocks.map(b => b.id === id ? { ...b, ...updates } : b));
  };

  const updateBlockStyle = (id: string, key: string, value: string) => {
    onChange(blocks.map(b => b.id === id ? { ...b, styles: { ...b.styles, [key]: value } } : b));
  };

  const moveBlock = (index: number, direction: -1 | 1) => {
    const newIndex = index + direction;
    if (newIndex < 0 || newIndex >= blocks.length) return;
    triggerHaptic('light');
    const newBlocks = [...blocks];
    [newBlocks[index], newBlocks[newIndex]] = [newBlocks[newIndex], newBlocks[index]];
    onChange(newBlocks);
  };

  const renderBlockPreview = (block: DesignBlock) => {
    const style = block.styles;
    switch (block.type) {
      case 'banner':
        return <div style={style}>{block.content}</div>;
      case 'text':
        return <p style={style}>{block.content}</p>;
      case 'image':
        return block.content ? <img src={block.content} style={style} alt="" className="object-cover" /> : <div className="w-full h-20 bg-muted rounded-lg flex items-center justify-center text-xs text-muted-foreground">No image set</div>;
      case 'divider':
        return <hr style={{ borderColor: style.borderColor || '#e5e5e5', margin: style.margin || '16px 0' }} />;
      case 'spacer':
        return <div style={{ height: style.height || '24px', background: 'repeating-linear-gradient(45deg, transparent, transparent 5px, rgba(0,0,0,0.03) 5px, rgba(0,0,0,0.03) 10px)' }} />;
      case 'html':
        return <div className="p-2 bg-muted/50 rounded text-xs font-mono overflow-hidden max-h-16" dangerouslySetInnerHTML={{ __html: block.content }} />;
    }
  };

  const renderBlockEditor = (block: DesignBlock) => {
    switch (block.type) {
      case 'banner':
      case 'text':
        return (
          <div className="space-y-3 pt-3">
            <div className="space-y-1">
              <Label className="text-xs">Content</Label>
              <textarea
                value={block.content}
                onChange={e => updateBlock(block.id, { content: e.target.value })}
                className="w-full h-16 rounded-lg text-xs p-2 border border-border bg-background resize-y"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Font Size</Label>
                <Input value={block.styles.fontSize || '14px'} onChange={e => updateBlockStyle(block.id, 'fontSize', e.target.value)} className="h-8 text-xs rounded-lg" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Color</Label>
                <input type="color" value={block.styles.color || '#333333'} onChange={e => updateBlockStyle(block.id, 'color', e.target.value)} className="w-full h-8 rounded-lg border border-border cursor-pointer" />
              </div>
              {block.type === 'banner' && (
                <div className="space-y-1">
                  <Label className="text-xs">Background</Label>
                  <input type="color" value={block.styles.backgroundColor || '#fef3c7'} onChange={e => updateBlockStyle(block.id, 'backgroundColor', e.target.value)} className="w-full h-8 rounded-lg border border-border cursor-pointer" />
                </div>
              )}
              <div className="space-y-1">
                <Label className="text-xs">Align</Label>
                <select value={block.styles.textAlign || 'left'} onChange={e => updateBlockStyle(block.id, 'textAlign', e.target.value)} className="w-full h-8 rounded-lg border border-border bg-background px-2 text-xs">
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </select>
              </div>
            </div>
          </div>
        );
      case 'image':
        return (
          <div className="space-y-3 pt-3">
            <div className="space-y-1">
              <Label className="text-xs">Image URL</Label>
              <Input value={block.content} onChange={e => updateBlock(block.id, { content: e.target.value })} placeholder="https://example.com/image.png" className="h-8 text-xs rounded-lg" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Max Height</Label>
                <Input value={block.styles.maxHeight || '200px'} onChange={e => updateBlockStyle(block.id, 'maxHeight', e.target.value)} className="h-8 text-xs rounded-lg" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Border Radius</Label>
                <Input value={block.styles.borderRadius || '8px'} onChange={e => updateBlockStyle(block.id, 'borderRadius', e.target.value)} className="h-8 text-xs rounded-lg" />
              </div>
            </div>
          </div>
        );
      case 'divider':
        return (
          <div className="space-y-3 pt-3">
            <div className="space-y-1">
              <Label className="text-xs">Color</Label>
              <input type="color" value={block.styles.borderColor || '#e5e5e5'} onChange={e => updateBlockStyle(block.id, 'borderColor', e.target.value)} className="w-full h-8 rounded-lg border border-border cursor-pointer" />
            </div>
          </div>
        );
      case 'spacer':
        return (
          <div className="space-y-3 pt-3">
            <div className="space-y-1">
              <Label className="text-xs">Height</Label>
              <Input value={block.styles.height || '24px'} onChange={e => updateBlockStyle(block.id, 'height', e.target.value)} className="h-8 text-xs rounded-lg" />
            </div>
          </div>
        );
      case 'html':
        return (
          <div className="space-y-3 pt-3">
            <div className="space-y-1">
              <Label className="text-xs">HTML / CSS / JS Code</Label>
              <textarea
                value={block.content}
                onChange={e => updateBlock(block.id, { content: e.target.value })}
                className="w-full h-32 rounded-lg text-xs p-2 border border-border bg-background font-mono resize-y"
                placeholder="<div>Your custom code here</div>"
              />
            </div>
          </div>
        );
    }
  };

  return (
    <div className="space-y-4 border-t border-border pt-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground">Design Editor</h3>
        <button onClick={() => setShowCssEditor(!showCssEditor)} className="text-xs text-primary hover:underline">
          {showCssEditor ? 'Hide CSS' : 'Custom CSS'}
        </button>
      </div>

      {/* Add Block Toolbar */}
      <div className="flex flex-wrap gap-1.5">
        {BLOCK_TYPES.map(bt => (
          <button
            key={bt.type}
            onClick={() => addBlock(bt.type)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background text-xs font-medium hover:bg-muted transition-colors"
          >
            <bt.icon className="w-3.5 h-3.5" />
            {bt.label}
          </button>
        ))}
      </div>

      {/* Blocks */}
      {blocks.length === 0 && (
        <div className="text-center py-8 border-2 border-dashed border-border rounded-xl">
          <Plus className="w-6 h-6 mx-auto text-muted-foreground mb-2" />
          <p className="text-xs text-muted-foreground">Add blocks to customize your checkout page</p>
        </div>
      )}

      <div className="space-y-2">
        {blocks.map((block, index) => (
          <div key={block.id} className="border border-border rounded-xl overflow-hidden bg-background">
            {/* Block header */}
            <div
              className="flex items-center gap-2 px-3 py-2 bg-muted/30 cursor-pointer"
              onClick={() => setExpandedBlock(expandedBlock === block.id ? null : block.id)}
            >
              <GripVertical className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="text-xs font-medium capitalize flex-1">{block.type}</span>
              <div className="flex items-center gap-1">
                <button onClick={e => { e.stopPropagation(); moveBlock(index, -1); }} disabled={index === 0} className="p-0.5 hover:bg-muted rounded disabled:opacity-30">
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <button onClick={e => { e.stopPropagation(); moveBlock(index, 1); }} disabled={index === blocks.length - 1} className="p-0.5 hover:bg-muted rounded disabled:opacity-30">
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                <button onClick={e => { e.stopPropagation(); removeBlock(block.id); }} className="p-0.5 hover:bg-destructive/10 rounded text-destructive">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Preview */}
            <div className="px-3 py-2 border-t border-border/50">
              {renderBlockPreview(block)}
            </div>

            {/* Editor (expanded) */}
            {expandedBlock === block.id && (
              <div className="px-3 pb-3 border-t border-border/50">
                {renderBlockEditor(block)}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* CSS Editor */}
      {showCssEditor && (
        <div className="space-y-2">
          <Label className="text-xs font-medium">Custom CSS</Label>
          <textarea
            placeholder=".phonixpay-btn { border-radius: 999px; }"
            value={customCss}
            onChange={e => onCssChange(e.target.value)}
            className="w-full h-24 rounded-xl text-xs p-3 border border-border bg-background font-mono resize-y"
          />
          <p className="text-xs text-muted-foreground">Advanced: Custom styles applied to your checkout page</p>
        </div>
      )}
    </div>
  );
};
