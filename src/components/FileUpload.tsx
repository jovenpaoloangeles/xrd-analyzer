import React from 'react';
import { useDropzone } from 'react-dropzone';
import { Upload } from 'lucide-react';
import { Button } from './ui/button';

interface FileUploadProps {
  onFileAccepted: (file: File) => void;
  accept?: string[];
  label?: React.ReactNode;
  description?: string;
  className?: string;
}

export const FileUpload: React.FC<FileUploadProps> = ({
  onFileAccepted,
  accept = ['.csv', '.txt', '.dat'],
  label = 'Upload File',
  description = 'CSV, TXT or DAT: angle first, then intensity',
  className = '',
}) => {
  const {
    getRootProps,
    getInputProps,
    isDragActive,
    open,
  } = useDropzone({
    accept: accept.reduce((acc, ext) => ({ ...acc, [ext]: [] }), {}),
    multiple: false,
    noClick: true,
    onDrop: (acceptedFiles) => {
      if (acceptedFiles.length > 0) {
        onFileAccepted(acceptedFiles[0]);
      }
    },
  });

  return (
    <div
      {...getRootProps({
        className:
          'flex flex-col items-center justify-center rounded-lg border border-dashed border-input bg-card p-6 [text-shadow:none] hover:border-foreground ' +
          (isDragActive ? 'border-foreground bg-accent ' : '') +
          className,
      })}
      tabIndex={0}
      aria-label={typeof label === 'string' ? label : 'File Upload'}
    >
      <input {...getInputProps()} />
      <div className="flex flex-col items-center text-muted-foreground mb-2">
        <Upload size={24} className="mb-3" aria-hidden="true" />
        <span className="font-semibold">{label}</span>
        <span className="text-center text-sm">{description}</span>
      </div>
      <Button type="button" onClick={open} className="mt-2">
        Choose a file
      </Button>
    </div>
  );
};
