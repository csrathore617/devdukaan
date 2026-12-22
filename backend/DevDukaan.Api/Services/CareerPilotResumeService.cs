using System.IO.Compression;
using System.Text;
using System.Xml;
using System.Text.RegularExpressions;
using b2xtranslator.txt;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Wordprocessing;
using UglyToad.PdfPig;
using UglyToad.PdfPig.Core;
using Microsoft.Extensions.Hosting;

namespace DevDukaan.Api.Services;

public sealed class CareerPilotResumeService
{
    public const long MaxResumeBytes = 10 * 1024 * 1024;
    private const int MaxExtractedCharacters = 1_000_000;
    private static readonly string[] KnownSkills =
    [
        "JavaScript", "TypeScript", "Java", "Python", "C#", "C++", "Go", "Ruby", "PHP", "Kotlin", "Swift",
        "React Native", "React", "Angular", "Vue.js", "Next.js", "Node.js", "Express.js", "Spring Boot",
        "Django", "FastAPI", "ASP.NET Core", "Laravel", "Flask", "Microservices", "REST APIs", "GraphQL",
        "MySQL", "PostgreSQL", "Microsoft SQL Server", "MongoDB", "Redis", "Oracle", "Docker", "Kubernetes",
        "AWS", "Microsoft Azure", "Google Cloud", "Git", "CI/CD", "HTML", "CSS"
    ];

    private static readonly Regex EmailPattern = new(
        @"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex PhonePattern = new(
        @"(?<!\w)(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{3,5}(?!\w)",
        RegexOptions.Compiled);
    private static readonly Regex ExperiencePattern = new(
        @"(?<!\d)(\d{1,2}(?:\.\d{1,2})?)\s*\+?\s*(?:years?|yrs?)\b",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex LabeledValuePattern = new(
        @"(?im)^\s*(?:current\s+(?:designation|title|role)|designation|job\s+title)\s*[:\-]\s*(.+?)\s*$",
        RegexOptions.Compiled);
    private static readonly Regex CurrentCompanyPattern = new(
        @"(?im)^\s*current\s+company\s*[:\-]\s*(.+?)\s*$",
        RegexOptions.Compiled);
    private static readonly Regex PreviousCompaniesPattern = new(
        @"(?im)^\s*previous\s+companies?\s*[:\-]\s*(.+?)\s*$",
        RegexOptions.Compiled);
    private static readonly Regex PreviousDesignationsPattern = new(
        @"(?im)^\s*previous\s+(?:designations?|titles?|roles?)\s*[:\-]\s*(.+?)\s*$",
        RegexOptions.Compiled);

    private readonly string _storageRoot;

    public CareerPilotResumeService(
        IConfiguration configuration,
        IHostEnvironment environment)
    {
        var storagePath = configuration["CareerPilot:ResumeStoragePath"];
        _storageRoot = Path.GetFullPath(
            string.IsNullOrWhiteSpace(storagePath)
                ? Path.Combine(environment.ContentRootPath, "App_Data", "careerpilot-resumes")
                : storagePath);
    }

    public async Task<ParsedResume> ParseAsync(IFormFile file, CancellationToken cancellationToken)
    {
        var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
        if (extension is not (".pdf" or ".doc" or ".docx"))
        {
            throw new ResumeValidationException("Upload a PDF, DOC or DOCX resume.");
        }

        if (file.Length is <= 0 or > MaxResumeBytes)
        {
            throw new ResumeValidationException("Resume file must be between 1 byte and 10 MB.");
        }

        await using var uploadStream = file.OpenReadStream();
        using var buffer = new MemoryStream((int)file.Length);
        await uploadStream.CopyToAsync(buffer, cancellationToken);
        var bytes = buffer.ToArray();

        var text = extension switch
        {
            ".pdf" => ExtractPdf(bytes),
            ".docx" => ExtractDocx(bytes),
            ".doc" => ExtractDoc(bytes),
            _ => throw new ResumeValidationException("Unsupported resume format.")
        };

        text = NormalizeText(text);
        if (string.IsNullOrWhiteSpace(text))
        {
            throw new ResumeValidationException("No readable text was found. Scanned resumes need OCR and cannot be parsed yet.");
        }

        return new ParsedResume(bytes, extension, ExtractProfile(text));
    }

    public async Task<string> SaveAsync(Guid userId, byte[] bytes, string extension, CancellationToken cancellationToken)
    {
        var userDirectory = Path.Combine(_storageRoot, userId.ToString("N"));
        Directory.CreateDirectory(userDirectory);

        var storedFileName = $"{Guid.NewGuid():N}{extension}";
        var finalPath = Path.Combine(userDirectory, storedFileName);
        await using var stream = new FileStream(
            finalPath,
            FileMode.CreateNew,
            FileAccess.Write,
            FileShare.None,
            81920,
            FileOptions.Asynchronous | FileOptions.WriteThrough);
        await stream.WriteAsync(bytes, cancellationToken);
        await stream.FlushAsync(cancellationToken);

        return storedFileName;
    }

    public FileStream OpenRead(Guid userId, string storedFileName)
    {
        var userDirectory = Path.GetFullPath(Path.Combine(_storageRoot, userId.ToString("N")));
        var filePath = Path.GetFullPath(Path.Combine(userDirectory, storedFileName));
        if (!filePath.StartsWith(userDirectory + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("Resume path is outside the user's storage directory.");
        }

        return new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read);
    }

    public void Delete(Guid userId, string storedFileName)
    {
        var userDirectory = Path.GetFullPath(Path.Combine(_storageRoot, userId.ToString("N")));
        var filePath = Path.GetFullPath(Path.Combine(userDirectory, storedFileName));
        if (!filePath.StartsWith(userDirectory + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("Resume path is outside the user's storage directory.");
        }

        if (File.Exists(filePath))
        {
            File.Delete(filePath);
        }
    }

    private static string ExtractPdf(byte[] bytes)
    {
        if (!bytes.AsSpan().StartsWith("%PDF-"u8))
        {
            throw new ResumeValidationException("The selected file is not a valid PDF.");
        }

        try
        {
            using var document = PdfDocument.Open(bytes);
            if (document.NumberOfPages > 1000)
            {
                throw new ResumeValidationException("The PDF has too many pages to process.");
            }

            var builder = new StringBuilder();
            foreach (var page in document.GetPages())
            {
                var lines = page.GetWords()
                    .GroupBy(word => Math.Round(word.Letters[0].StartBaseLine.Y, 1))
                    .OrderByDescending(line => line.Key);
                foreach (var line in lines)
                {
                    builder.AppendLine(string.Join(
                        " ",
                        line.OrderBy(word => word.BoundingBox.Left).Select(word => word.Text)));
                }

                if (builder.Length > MaxExtractedCharacters)
                {
                    throw new ResumeValidationException("The extracted resume text exceeds the supported size.");
                }
            }

            return builder.ToString();
        }
        catch (ResumeValidationException)
        {
            throw;
        }
        catch (Exception exception) when (
            exception is PdfDocumentFormatException or InvalidOperationException or ArgumentException or IOException)
        {
            throw new ResumeValidationException("The PDF could not be read. Check the file and try again.", exception);
        }
    }

    private static string ExtractDocx(byte[] bytes)
    {
        if (!bytes.AsSpan().StartsWith("PK"u8))
        {
            throw new ResumeValidationException("The selected file is not a valid DOCX document.");
        }

        try
        {
            using var archive = new ZipArchive(new MemoryStream(bytes), ZipArchiveMode.Read);
            if (archive.Entries.Count > 1000 ||
                archive.Entries.Sum(entry => entry.Length) > 30 * 1024 * 1024 ||
                archive.GetEntry("word/document.xml") is null)
            {
                throw new ResumeValidationException("The DOCX document is invalid or too complex to process.");
            }

            foreach (var entry in archive.Entries.Where(entry => entry.Length > 0))
            {
                if (entry.Length / (double)Math.Max(entry.CompressedLength, 1) > 200)
                {
                    throw new ResumeValidationException("The DOCX contains an unsafe compressed file.");
                }
            }

            using var stream = new MemoryStream(bytes, writable: false);
            using var document = WordprocessingDocument.Open(stream, false);
            var body = document.MainDocumentPart?.Document?.Body;
            if (body is null) return string.Empty;

            return string.Join(
                Environment.NewLine,
                body.Descendants<Paragraph>().Select(paragraph => paragraph.InnerText));
        }
        catch (ResumeValidationException)
        {
            throw;
        }
        catch (Exception exception) when (
            exception is OpenXmlPackageException or XmlException or InvalidDataException or IOException or ArgumentException)
        {
            throw new ResumeValidationException("The DOCX could not be read. Check the file and try again.", exception);
        }
    }

    private static string ExtractDoc(byte[] bytes)
    {
        if (!bytes.AsSpan().StartsWith(new byte[] { 0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1 }))
        {
            throw new ResumeValidationException("The selected file is not a valid legacy DOC document.");
        }

        try
        {
            var temporaryPath = Path.Combine(Path.GetTempPath(), $"{Guid.NewGuid():N}.doc");
            string text;
            try
            {
                File.WriteAllBytes(temporaryPath, bytes);
                text = DocTextExtractor.ExtractTextFromFile(temporaryPath);
            }
            finally
            {
                if (File.Exists(temporaryPath))
                {
                    File.Delete(temporaryPath);
                }
            }

            if (text.Length > MaxExtractedCharacters)
            {
                throw new ResumeValidationException("The extracted resume text exceeds the supported size.");
            }

            return text;
        }
        catch (ResumeValidationException)
        {
            throw;
        }
        catch (Exception exception) when (exception is InvalidDataException or IOException or ArgumentException)
        {
            throw new ResumeValidationException("The DOC file could not be read. Check the file and try again.", exception);
        }
    }

    private static ResumeProfileFields ExtractProfile(string text)
    {
        var candidateName = ExtractCandidateName(text);
        var email = EmailPattern.Match(text).Value;
        var phone = PhonePattern.Match(text).Value;
        var experience = ExperiencePattern.Matches(text)
            .Select(match => double.TryParse(match.Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture, out var years)
                ? (double?)years
                : null)
            .FirstOrDefault(years => years.HasValue);

        var skills = KnownSkills
            .Where(skill => Regex.IsMatch(
                text,
                $@"(?<![\w+#.]){Regex.Escape(skill)}(?![\w+#.])",
                RegexOptions.IgnoreCase))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
        var languages = skills.Where(skill => new[]
            {
                "JavaScript", "TypeScript", "Java", "Python", "C#", "C++", "Go", "Ruby", "PHP", "Kotlin", "Swift"
            }.Contains(skill, StringComparer.OrdinalIgnoreCase))
            .ToArray();
        var frameworks = skills.Except(languages, StringComparer.OrdinalIgnoreCase)
            .Where(skill => new[]
            {
                "React Native", "React", "Angular", "Vue.js", "Next.js", "Node.js", "Express.js", "Spring Boot",
                "Django", "FastAPI", "ASP.NET Core", "Laravel", "Flask"
            }.Contains(skill, StringComparer.OrdinalIgnoreCase))
            .ToArray();
        var databases = skills.Where(skill => new[]
            {
                "MySQL", "PostgreSQL", "Microsoft SQL Server", "MongoDB", "Redis", "Oracle"
            }.Contains(skill, StringComparer.OrdinalIgnoreCase))
            .ToArray();
        var keywords = skills.Select(skill => $"{skill} Developer").Distinct(StringComparer.OrdinalIgnoreCase).ToArray();

        var labeledValue = LabeledValuePattern.Match(text).Groups[1].Value.Trim();
        return new ResumeProfileFields(
            candidateName,
            email,
            phone,
            experience,
            skills,
            languages,
            frameworks,
            databases,
            keywords,
            labeledValue,
            CurrentCompanyPattern.Match(text).Groups[1].Value.Trim(),
            ExtractLabeledList(PreviousCompaniesPattern.Match(text).Groups[1].Value),
            ExtractSectionItems(text, "education|academic qualifications|qualifications"),
            ExtractSectionItems(text, "certifications?|licenses?"),
            ExtractLabeledList(PreviousDesignationsPattern.Match(text).Groups[1].Value));
    }

    private static string[] ExtractLabeledList(string value)
    {
        return value.Split([',', ';', '|'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(item => item.Length <= 120)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
    }

    private static string[] ExtractSectionItems(string text, string sectionNames)
    {
        var heading = new Regex($@"^\s*(?:{sectionNames})\s*:?\s*$", RegexOptions.IgnoreCase | RegexOptions.Compiled);
        var otherHeading = new Regex(
            @"^\s*(?:summary|objective|profile|experience|work experience|employment|skills|technical skills|projects|education|certifications?|licenses?|achievements|interests|references)\s*:?\s*$",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);
        var collecting = false;
        var values = new List<string>();
        foreach (var rawLine in text.Split('\n', StringSplitOptions.TrimEntries))
        {
            if (heading.IsMatch(rawLine))
            {
                collecting = true;
                continue;
            }

            if (collecting && otherHeading.IsMatch(rawLine))
            {
                break;
            }

            if (!collecting) continue;

            var value = rawLine.Trim().TrimStart('-', '*', '•', '·').Trim();
            if (value.Length is > 0 and <= 120)
            {
                values.Add(value);
            }
        }

        return values.Distinct(StringComparer.OrdinalIgnoreCase).Take(20).ToArray();
    }

    private static string ExtractCandidateName(string text)
    {
        var excluded = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "resume", "curriculum", "vitae", "profile", "summary", "experience", "objective",
            "professional", "developer", "engineer", "manager", "contact"
        };
        foreach (var line in text.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Take(6))
        {
            var candidate = Regex.Replace(line, @"\s+", " ").Trim(' ', '|', '-', ':');
            var words = candidate.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (words.Length is < 2 or > 4 ||
                candidate.Length > 80 ||
                candidate.Contains('@') ||
                candidate.Any(char.IsDigit) ||
                words.All(word => excluded.Contains(word)))
            {
                continue;
            }

            if (words.All(word => word.Length > 1 && word.All(character => char.IsLetter(character) || character is '.' or '\'' or '-')))
            {
                return candidate;
            }
        }

        return string.Empty;
    }

    private static string NormalizeText(string text)
    {
        return Regex.Replace(text, @"[ \t]+", " ")
            .Replace("\0", string.Empty, StringComparison.Ordinal)
            .Trim();
    }
}

public record ParsedResume(byte[] Bytes, string Extension, ResumeProfileFields Fields);

public record ResumeProfileFields(
    string CandidateName,
    string Email,
    string Mobile,
    double? TotalYearsExperience,
    string[] TechnicalSkills,
    string[] ProgrammingLanguages,
    string[] Frameworks,
    string[] Databases,
    string[] SearchKeywords,
    string CurrentDesignation,
    string CurrentCompany,
    string[] PreviousCompanies,
    string[] Education,
    string[] Certifications,
    string[] PreviousDesignations);

public sealed class ResumeValidationException : Exception
{
    public ResumeValidationException(string message) : base(message)
    {
    }

    public ResumeValidationException(string message, Exception innerException) : base(message, innerException)
    {
    }
}
